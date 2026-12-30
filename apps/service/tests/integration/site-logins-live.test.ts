import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { addMember, BASE, createOrganization, removeMember, rpc, serverUp, signIn } from "./harness";

/*
 * A test account's login for a site, through the real dev worker: the password goes in once and comes out nowhere. Every query the screens
 * and the exports use is read, the whole local database state of the worker is searched, and so is the stack's own log when the
 * runner gives its path (`STACK_LOG`).
 */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");
// Fresh values for each run: what an earlier run left in the worker's state or in the log must not count for this one.
const CANARY = randomUUID();
const PASSWORD = `Pw-LIVE-${CANARY}-ünï!`;
const USERNAME = `live.${CANARY.slice(0, 8)}@loginhost.example.de`;
const HOST = "loginhost.example.de";

/** Every file under `directory`, read as bytes and as text: a sealed value is binary-safe text, a leak would be found either way. */
const filesUnder = (directory: string): string[] => {
    try {
        // The entry says what it is, so a file that goes away meanwhile does not empty the list of its folder.
        return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
            const path = join(directory, entry.name);

            return entry.isDirectory() ? filesUnder(path) : [path];
        });
    } catch {
        return [];
    }
};

/** The bytes of a file. SQLite removes its side files (`-wal`, `-shm`, `-journal`) whenever it likes: one that is gone since the listing holds nothing. */
const bytesOf = (file: string): Buffer => {
    try {
        return readFileSync(file);
    } catch (error) {
        if ((error as { code?: unknown }).code === "ENOENT" && /-(?:wal|shm|journal)$/u.test(file)) {
            return Buffer.alloc(0);
        }

        throw error;
    }
};

const containing = (needle: string, files: string[]): string[] => files.filter((file) => bytesOf(file).includes(Buffer.from(needle)));

describe.skipIf(!up)("a site's login through the real dev worker", () => {
    it("is stored sealed, shown masked, refused to a member, and the password is nowhere in the state, the queries or the log", async () => {
        const owner = await signIn("it-login-owner@example.com", "Login Owner");
        const organizationId = await createOrganization(owner, "Login Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "agency", sites: [{ address: HOST, name: "Login Host", reports: [recorded], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const save = await rpc(
            owner,
            "site_logins:set",
            { assuranceGiven: true, loginUrl: `https://${HOST}/anmelden`, password: PASSWORD, paths: ["/konto", "/konto/bestellungen"], siteId, successCheck: { kind: "url-prefix", value: "/konto" }, username: USERNAME },
            organizationId,
        );

        expect(save.ok, save.message).toBe(true);

        const shown = await rpc<{ login: { maskedUsername: string } | null }>(owner, "site_logins:get", { siteId }, organizationId);

        expect(shown.value?.login?.maskedUsername).toBe("l***@loginhost.example.de");

        // Everything a screen, an export or an agent reads about the site.
        const runs = await rpc<{ _id: string }[]>(owner, "runs:list", { siteId }, organizationId);
        const runId = runs.value?.[0]?._id ?? "";
        const outputs: unknown[] = [
            shown,
            await rpc(owner, "runs:get", { runId, withCarried: true }, organizationId),
            await rpc(owner, "runs:exportReport", { runId }, organizationId),
            await rpc(owner, "runs:exportCsv", { runId }, organizationId),
            await rpc(owner, "sites:get", { siteId }, organizationId),
            await rpc(owner, "sites:list", {}, organizationId),
            runs,
            await rpc(owner, "activity:forOrganization", {}, organizationId),
            await rpc(owner, "activity:forSite", { siteId }, organizationId),
            await rpc(owner, "findings:across", {}, organizationId),
        ];

        expect(runId).not.toBe("");

        // The HTTP API with a key of the widest scope, and the MCP server with a token that may write: what an agent or a pipeline reads.
        const key = await rpc<{ key: string }>(owner, "api_keys:create", { days: 0, name: "leak", scope: "run" }, organizationId);

        expect(key.ok, key.message).toBe(true);

        for (const path of ["/api/v1/sites", `/api/v1/runs/${runId}`, `/api/v1/runs/${runId}/findings`]) {
            // eslint-disable-next-line no-await-in-loop -- a few routes, one after another
            const response = await fetch(`${BASE}${path}`, { headers: { authorization: `Bearer ${key.value?.key ?? ""}` } });

            expect(response.status, path).toBe(200);
            outputs.push(await response.text());
        }

        const token = await rpc<{ key: string }>(owner, "tokens:create", { days: 30, name: "leak", write: true }, organizationId);

        // The MCP server may be switched off in this stack; then there is nothing to read there.
        if (token.ok) {
            for (const [name, args] of [["whoami", {}], ["list_sites", {}], ["get_fix_plan", { includeIgnored: true, siteId }], ["get_check", { runId }]] as const) {
                // eslint-disable-next-line no-await-in-loop -- a few tools, one after another
                const response = await fetch(`${BASE}/mcp`, {
                    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/call", params: { arguments: args, name } }),
                    headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "x-api-key": token.value?.key ?? "" },
                    method: "POST",
                });

                expect(response.status, name).toBe(200);
                outputs.push(await response.text());
            }
        }

        for (const output of outputs) {
            expect(JSON.stringify(output)).not.toContain(PASSWORD);
            expect(JSON.stringify(output)).not.toContain(USERNAME);
        }

        // A member and a viewer may neither read nor change it.
        const member = await signIn("it-login-member@example.com", "Login Member");

        await addMember(organizationId, member, "member");
        expect(await rpc(member, "site_logins:get", { siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(member, "site_logins:remove", { siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
        removeMember(organizationId, member);

        // The worker's whole local state, and the stack's log, hold neither the password nor the username in the clear.
        const state = filesUnder(join(process.cwd(), ".wrangler", "state"));
        const logs = process.env["STACK_LOG"] === undefined ? [] : [process.env["STACK_LOG"]];

        expect(state.length).toBeGreaterThan(0);
        expect(containing(PASSWORD, [...state, ...logs])).toEqual([]);
        expect(containing(CANARY, [...state, ...logs])).toEqual([]);
        expect(containing(USERNAME, [...state, ...logs])).toEqual([]);

        // Removing the details removes the row.
        expect((await rpc(owner, "site_logins:remove", { siteId }, organizationId)).ok).toBe(true);
        expect((await rpc<{ login: unknown }>(owner, "site_logins:get", { siteId }, organizationId)).value?.login).toBeNull();
    });
});
