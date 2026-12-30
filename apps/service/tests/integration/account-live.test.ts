import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import { addMember, BASE, createOrganization, rpc, serverUp, signIn } from "./harness";

const up = await serverUp();
const PASSWORD = "Test-Passw0rd-1!";
const NEW_PASSWORD = "Neues-Passw0rd-2!";
const adminToken = ((): string => {
    try {
        return /^LUNORA_ADMIN_TOKEN=(.+)$/m.exec(readFileSync(".dev.vars", "utf8"))?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
    } catch {
        return "";
    }
})();

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** One POST against better-auth; a 429 from its per-address limiter is waited out. */
const auth = async (path: string, body: unknown, cookie?: string): Promise<{ json: Record<string, unknown>; response: Response }> => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await fetch(`${BASE}/api/auth${path}`, {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }), origin: BASE },
            method: "POST",
        });

        if (response.status !== 429) {
            return { json: (await response.json().catch(() => ({}))) as Record<string, unknown>, response };
        }

        await sleep((Number(response.headers.get("x-retry-after")) || 10) * 1000 + 500);
    }

    throw new Error(`still rate-limited on ${path}`);
};

const signInWith = async (email: string, password: string) => auth("/sign-in/email", { email, password });
const mailTo = async (to: string, subjectMatch: string) => waitForMail({ adminToken, baseUrl: BASE, subjectMatch, timeoutMs: 20_000, to });

/** Rows of the organisation's `sites` table, over every shard file of the local dev worker (the shard id is a hash, the document names the organisation). */
const siteRows = (organizationId: string): number => {
    const dir = join(process.cwd(), ".wrangler/state/v3/do/lanthari-ShardDO");
    let rows = 0;

    for (const file of readdirSync(dir).filter((name) => name.endsWith(".sqlite"))) {
        try {
            rows += Number(execFileSync("sqlite3", [join(dir, file), `select count(*) from sites where json_extract(__doc__, '$.organizationId')='${organizationId}'`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim());
        } catch {
            // A shard file without a `sites` table (another kind of shard) has nothing to count.
        }
    }

    return rows;
};

describe.skipIf(!up || adminToken === "")("account lifecycle through the real dev worker: verification, password reset, erasure", () => {
    it("sign-up sends a verification mail, sign-in is refused until the link is followed, then it works", async () => {
        const email = `it-account-verify-${Date.now().toString(36)}@example.com`;
        const created = await auth("/sign-up/email", { email, name: "Account Verify", password: PASSWORD });

        expect(created.response.status).toBe(200);
        expect((created.json["user"] as { emailVerified: boolean }).emailVerified).toBe(false);

        // Sign-up opens no session while the address is unverified.
        expect(created.json["token"]).toBeNull();
        expect(created.response.headers.getSetCookie().join(";")).not.toContain("session_token");

        const mail = await mailTo(email, "Bestätige deine E-Mail-Adresse");
        const link = extractLink(mail, { match: "/verify-email" });

        expect(new URL(link).origin).toBe(BASE);

        // Before the link: refused with a fixed code, and no session.
        const refused = await signInWith(email, PASSWORD);

        expect(refused.response.status).toBe(403);
        expect(refused.json["code"]).toBe("EMAIL_NOT_VERIFIED");
        expect(refused.response.headers.getSetCookie().join(";")).not.toContain("session_token");

        // A tampered token verifies nothing.
        const broken = await fetch(link.replace(/token=[^&]+/, "token=not-a-token"), { redirect: "manual" });

        expect(`${broken.status} ${broken.headers.get("location") ?? ""}`).toMatch(/error|^4/i);
        expect((await signInWith(email, PASSWORD)).response.status).toBe(403);

        // Following the link verifies the address and, with `autoSignInAfterVerification`, opens a session.
        const verified = await fetch(link, { redirect: "manual" });

        expect(verified.status).toBeLessThan(400);
        expect(verified.headers.getSetCookie().join(";")).toContain("session_token");

        const ok = await signInWith(email, PASSWORD);

        expect(ok.response.status).toBe(200);
        expect((ok.json["user"] as { email: string; emailVerified: boolean })).toMatchObject({ email, emailVerified: true });
        expect(await signInWith(email, `${PASSWORD}x`)).toMatchObject({ response: expect.objectContaining({ status: 401 }) });
    }, 90_000);

    it("a password reset mail arrives, its token sets a new password, the old one stops working and the token is single-use", async () => {
        const email = `it-account-reset-${Date.now().toString(36)}@example.com`;

        await signIn(email, "Account Reset");

        const requested = await auth("/request-password-reset", { email, redirectTo: `${BASE}/auth/reset-password` });

        expect(requested.response.status).toBe(200);

        const mail = await mailTo(email, "Neues Passwort");
        const link = extractLink(mail, { match: "/reset-password" });
        const landed = await fetch(link, { redirect: "manual" });
        const token = new URL(landed.headers.get("location") ?? "", BASE).searchParams.get("token") ?? "";

        expect(token).not.toBe("");

        // A wrong token changes nothing; the right one does.
        expect((await auth("/reset-password", { newPassword: NEW_PASSWORD, token: `${token}x` })).response.status).toBeGreaterThanOrEqual(400);
        expect((await signInWith(email, PASSWORD)).response.status).toBe(200);
        expect((await auth("/reset-password", { newPassword: NEW_PASSWORD, token })).response.status).toBe(200);

        expect((await signInWith(email, PASSWORD)).response.status).toBe(401);
        expect((await signInWith(email, NEW_PASSWORD)).response.status).toBe(200);

        // The token is used up.
        expect((await auth("/reset-password", { newPassword: PASSWORD, token })).response.status).toBeGreaterThanOrEqual(400);
        expect((await signInWith(email, NEW_PASSWORD)).response.status).toBe(200);
    }, 90_000);

    it("the mails follow the person's language: the language switch's cookie, else the browser's", async () => {
        const email = `it-account-english-${Date.now().toString(36)}@example.com`;
        const response = await fetch(`${BASE}/api/auth/sign-up/email`, {
            body: JSON.stringify({ email, name: "Account English", password: PASSWORD }),
            headers: { "accept-language": "en-GB,en;q=0.9", "content-type": "application/json", origin: BASE },
            method: "POST",
        });

        expect(response.status).toBe(200);
        expect((await mailTo(email, "Confirm your email address")).subject).toBe("Confirm your email address for Lanthari");
    }, 90_000);

    it("a reset request for an unknown address answers like a known one and sends no mail", async () => {
        const unknown = `it-account-nobody-${Date.now().toString(36)}@example.com`;
        const answer = await auth("/request-password-reset", { email: unknown, redirectTo: `${BASE}/auth/reset-password` });

        expect(answer.response.status).toBe(200);
        await expect(waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "Neues Passwort", timeoutMs: 2000, to: unknown })).rejects.toThrow(/no mail to .* within 2000ms/);
    }, 90_000);

    it("a person deletes their own account by mail; an organisation with another owner stays", async () => {
        const stamp = Date.now().toString(36);
        const email = `it-account-delete-${stamp}@example.com`;
        const person = await signIn(email, "Account Delete");
        const organizationId = await createOrganization(person, "Lösch Agentur");
        const other = await signIn(`it-account-delete-other-${stamp}@example.com`, "Other Owner");

        await addMember(organizationId, other, "owner");

        // A personal MCP token the person made, when the MCP server is on: it must stop working with the account.
        const token = (await rpc<{ key: string }>(person, "tokens:create", { days: 30, name: "before deletion", write: false }, organizationId)).value?.key;
        const mcpStatus = async (): Promise<number> =>
            (await fetch(`${BASE}/mcp`, { body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }), headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "x-api-key": token ?? "" }, method: "POST" })).status;

        if (token) {
            expect(await mcpStatus()).toBe(200);
        }

        expect((await auth("/delete-user", { callbackURL: "/auth/sign-in" }, person.cookie)).response.status).toBe(200);

        const mail = await mailTo(email, "Bestätige das Löschen");
        const link = extractLink(mail, { match: "/delete-user" });

        expect(new URL(link).origin).toBe(BASE);
        expect((await fetch(link, { headers: { cookie: person.cookie }, redirect: "manual" })).status).toBeLessThan(400);
        expect((await signInWith(email, PASSWORD)).response.status).toBeGreaterThanOrEqual(400);

        if (token) {
            expect(await mcpStatus()).toBe(401);
        }

        const members = (await (await fetch(`${BASE}/api/auth/organization/get-full-organization?organizationId=${organizationId}`, { headers: { cookie: other.cookie } })).json()) as { members: { userId: string }[] };

        expect(members.members.map((member) => member.userId)).not.toContain(person.userId);

        // The organisation's feed says the member left, by id only.
        let actions: string[] = [];

        for (let attempt = 0; attempt < 20 && !actions.includes("member.left"); attempt += 1) {
            actions = ((await rpc<{ activity: { action: string }[] }>(other, "saas:overview", {}, organizationId)).value?.activity ?? []).map((entry) => entry.action);

            if (!actions.includes("member.left")) {
                await sleep(250);
            }
        }

        expect(actions).toContain("member.left");
    }, 90_000);

    it("deleting the account of the only person in an organisation erases the organisation's sites", async () => {
        const email = `it-account-alone-${Date.now().toString(36)}@example.com`;
        const session = await signIn(email, "Account Alone");
        const organizationId = await createOrganization(session, "Allein Agentur");
        const seeded = await rpc(session, "dev:seedDemo", { sites: [{ address: "alone.example.de", name: "Alone Site", recipients: [], reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);
        expect((await auth("/delete-user", { callbackURL: "/auth/sign-in" }, session.cookie)).response.status).toBe(200);

        const mail = await mailTo(email, "Bestätige das Löschen");

        expect((await fetch(extractLink(mail, { match: "/delete-user" }), { headers: { cookie: session.cookie }, redirect: "manual" })).status).toBeLessThan(400);
        expect((await signInWith(email, PASSWORD)).response.status).toBeGreaterThanOrEqual(400);

        const deadline = Date.now() + 20_000;

        while (siteRows(organizationId) > 0 && Date.now() < deadline) {
            await sleep(250);
        }

        expect(siteRows(organizationId)).toBe(0);
    }, 90_000);

    it("deleting an organisation erases its sites", async () => {
        const email = `it-account-erase-${Date.now().toString(36)}@example.com`;
        const session = await signIn(email, "Account Erase");
        const organizationId = await createOrganization(session, "Erase Agentur");
        const seeded = await rpc(session, "dev:seedDemo", { sites: [{ address: "erase.example.de", name: "Erase Site", recipients: [], reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);
        expect(siteRows(organizationId)).toBeGreaterThan(0);

        // The erasure runs through the scheduler after the deletion; wait for it.
        const deleted = await auth("/organization/delete", { organizationId }, session.cookie);

        expect(deleted.response.status, JSON.stringify(deleted.json)).toBe(200);

        const deadline = Date.now() + 20_000;

        while (siteRows(organizationId) > 0 && Date.now() < deadline) {
            await sleep(250);
        }

        expect(siteRows(organizationId)).toBe(0);
    }, 90_000);
});
