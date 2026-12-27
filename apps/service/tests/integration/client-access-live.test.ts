import { readFileSync } from "node:fs";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { beforeAll, describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { addMember, BASE, createOrganization, makePlatformAdmin, rpc, serverUp, signIn } from "./harness";
import type { Ids } from "../support/client-procedures";
import { PROCEDURES } from "../support/client-procedures";

/*
 * The client role against the real dev worker (plan 027): an agency's customer is invited to one site, accepts, sees it read
 * only, is refused on every other site and on every other procedure of the app, and loses the view the moment they are removed.
 */

const up = await serverUp();
const devVars = ((): string => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})();
const value = (name: string): string => new RegExp(`^${name}=(.+)$`, "m").exec(devVars)?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
const adminToken = value("LUNORA_ADMIN_TOKEN");
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");
const stamp = Date.now().toString(36);

const auth = async (session: Session, path: string, body: unknown): Promise<{ json: Record<string, unknown>; status: number }> => {
    const response = await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE }, method: "POST" });

    return { json: (await response.json().catch(() => ({}))) as Record<string, unknown>, status: response.status };
};

/** The id of a person's member row in the organisation, which is what better-auth's member routes take (not the user id). */
const memberIdOf = async (owner: Session, organizationId: string, userId: string): Promise<string> => {
    const response = await fetch(`${BASE}/api/auth/organization/list-members?organizationId=${organizationId}`, { headers: { cookie: owner.cookie } });
    const { members } = (await response.json()) as { members: { id: string; userId: string }[] };

    return members.find((member) => member.userId === userId)?.id ?? "";
};

const authGet = async (session: Session, path: string): Promise<number> => (await fetch(`${BASE}/api/auth${path}`, { headers: { cookie: session.cookie } })).status;

interface Listed {
    sites: { site: { _id: string; clientId?: string } }[];
}

/** The ids of a seeded organisation: its sites, each under a client of its own, named after its address, and the run of each. */
const seed = async (owner: Session, organizationId: string, hosts: string[]): Promise<{ client: string[]; run: string[]; site: string[] }> => {
    const seeded = await rpc(owner, "dev:seedDemo", { plan: "agency", sites: hosts.map((address) => ({ address, client: `Kunde ${address}`, name: address, reports: [recorded], verified: true })) }, organizationId);

    expect(seeded.ok, seeded.message).toBe(true);

    const listed = await rpc<Listed>(owner, "sites:list", {}, organizationId);
    const site = (listed.value?.sites ?? []).map((entry) => entry.site._id);
    const client = (listed.value?.sites ?? []).map((entry) => entry.site.clientId ?? "");
    const run = await Promise.all(site.map(async (siteId) => (await rpc<{ _id: string }[]>(owner, "runs:list", { siteId }, organizationId)).value?.[0]?._id ?? ""));

    return { client, run, site };
};

/** Invites `email` as a contact of the client `clientId` the way the screen does: the hold first, then better-auth's invitation. Answers the invitation's id. */
const inviteClient = async (owner: Session, organizationId: string, organizationName: string, email: string, clientId: string): Promise<string> => {
    const hold = await rpc(owner, "clients:invite", { clientId, email }, organizationId);

    expect(hold.ok, hold.message).toBe(true);
    expect((await auth(owner, "/organization/invite-member", { email, organizationId, role: "client" })).status).toBe(200);

    const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: `Einladung zu ${organizationName}`, timeoutMs: 30_000, to: email });

    return new URL(extractLink(mail, { match: "/invitation" }) ?? "").searchParams.get("invitationId") ?? "";
};

const NOT_ALLOWED = new Set(["FORBIDDEN", "FORBIDDEN_SHARD", "UNAUTHORIZED"]);

describe.skipIf(!up || adminToken === "")("a client of an agency (real dev worker)", () => {
    const agencyName = `Kunden Agentur ${stamp}`;
    let owner: Session;
    let ownerB: Session;
    let platform: Session;
    let client: Session;
    let clientEmail: string;
    let orgA: string;
    let orgB: string;
    let a: { client: string[]; run: string[]; site: string[] };
    let b: { client: string[]; run: string[]; site: string[] };

    beforeAll(async () => {
        // One after the other: parallel sign-ups race on the local D1 file.
        owner = await signIn(`it-client-owner-${stamp}@example.com`, "Client Owner");
        ownerB = await signIn(`it-client-owner-b-${stamp}@example.com`, "Client Owner B");
        platform = await signIn(`it-client-platform-${stamp}@example.com`, "Client Platform");
        makePlatformAdmin(platform);
        orgA = await createOrganization(owner, agencyName);
        orgB = await createOrganization(ownerB, `Andere Agentur ${stamp}`);
        a = await seed(owner, orgA, ["kunde-eins.example.de", "kunde-zwei.example.de"]);
        b = await seed(ownerB, orgB, ["fremd.example.de"]);

        clientEmail = `it-client-${stamp}@example.com`;

        const invitationId = await inviteClient(owner, orgA, agencyName, clientEmail, a.client[0]!);

        client = await signIn(clientEmail, "Kunde");
        expect((await auth(client, "/organization/accept-invitation", { invitationId })).status).toBe(200);
        client.organizationId = orgA;
    });

    describe("the invitation to a view", () => {
        it("takes no seat: the organisation's seat count stays with the people who work in it", async () => {
            expect((await rpc<{ seats?: number }>(owner, "saas:me", {})).value?.seats).toBe(1);
            expect((await rpc<{ orgRole?: string; seats?: number }>(client, "saas:me", {})).value).toMatchObject({ orgRole: "client" });
            expect((await rpc<{ seats?: number }>(client, "saas:me", {})).value?.seats).toBeUndefined();
        });

        it("refuses a client invitation that has no hold, one with another role next to it, and a role change into or out of client", async () => {
            const stranger = `it-client-hold-${stamp}@example.com`;

            expect((await auth(owner, "/organization/invite-member", { email: stranger, organizationId: orgA, role: "client" })).status).toBe(403);
            expect((await auth(owner, "/organization/invite-member", { email: stranger, organizationId: orgA, role: "client,admin" })).status).toBe(403);
            expect((await rpc(owner, "clients:invite", { clientId: a.client[0]!, email: stranger }, orgA)).ok).toBe(true);
            expect((await auth(owner, "/organization/invite-member", { email: stranger, organizationId: orgA, role: "client,admin" })).status).toBe(403);
            await rpc(owner, "clients:cancelInvite", { email: stranger }, orgA);
        });

        it("refuses a change of role into or out of client, by the member's own id, and leaves both roles as they were", async () => {
            const worker = await signIn(`it-client-worker-${stamp}@example.com`, "Client Worker");

            await addMember(orgA, worker, "member");

            const clientRow = await memberIdOf(owner, orgA, client.userId);
            const workerRow = await memberIdOf(owner, orgA, worker.userId);

            // The ids are member ids: with a user id better-auth answers MEMBER_NOT_FOUND before the hook runs, which would prove nothing.
            expect(clientRow).not.toBe(client.userId);

            const out = await auth(owner, "/organization/update-member-role", { memberId: clientRow, organizationId: orgA, role: "member" });
            const into = await auth(owner, "/organization/update-member-role", { memberId: workerRow, organizationId: orgA, role: "client" });

            expect(out.status).toBe(403);
            expect(out.json["message"]).toContain("the role of a client does not change");
            expect(into.status).toBe(403);
            expect(into.json["message"]).toContain("the role of a client does not change");
            expect((await rpc<{ orgRole?: string }>(client, "saas:me", {})).value?.orgRole).toBe("client");
            expect((await rpc<{ orgRole?: string }>(worker, "saas:me", {})).value?.orgRole).toBe("member");
        });

        it("tells the owners and admins in the feed, by ids and counts, with no address", async () => {
            // A new session of the client is a sign-in into the organisation.
            await signIn(clientEmail, "Kunde");

            const feed = await rpc<{ entries: { action: string; meta: Record<string, unknown> }[] }>(owner, "activity:forOrganization", {}, orgA);
            const mine = (feed.value?.entries ?? []).filter((entry) => entry.action.startsWith("client."));

            expect(mine.map((entry) => entry.action)).toEqual(expect.arrayContaining(["client.invited", "client.signed_in"]));
            expect(mine.find((entry) => entry.action === "client.invited")?.meta).toEqual({ clientId: a.client[0] });
            expect(JSON.stringify(mine)).not.toContain("example.com");
        });
    });

    describe("what the client sees", () => {
        it("lists only the assigned site, and reads its history, report, statuses and CSV", async () => {
            const sites = await rpc<{ sites: { siteId: string }[] }>(client, "clients:sites", {}, orgA);

            expect(sites.value?.sites.map((entry) => entry.siteId)).toEqual([a.site[0]]);

            const site = await rpc<{ runs: { runId: string }[] }>(client, "clients:site", { siteId: a.site[0] }, orgA);
            const run = await rpc<{ report: string }>(client, "clients:run", { runId: a.run[0] }, orgA);
            const states = await rpc<unknown[]>(client, "clients:findings", { siteId: a.site[0] }, orgA);
            const csv = await rpc<{ csv: string }>(client, "clients:exportCsv", { runId: a.run[0] }, orgA);

            expect(site.value?.runs.map((entry) => entry.runId)).toContain(a.run[0]);
            expect(JSON.parse(run.value?.report ?? "{}")).toHaveProperty("findings");
            expect(states.ok).toBe(true);
            expect(csv.value?.csv.length).toBeGreaterThan(20);
        });

        it("is refused another site of the agency, its runs and downloads, and another organisation's, alike", async () => {
            for (const [siteId, runId] of [
                [a.site[1], a.run[1]],
                [b.site[0], b.run[0]],
            ] as const) {
                expect(await rpc(client, "clients:site", { siteId }, orgA), siteId).toMatchObject({ code: "NOT_FOUND", ok: false });
                expect(await rpc(client, "clients:run", { runId }, orgA), runId).toMatchObject({ code: "NOT_FOUND", ok: false });
                expect(await rpc(client, "clients:findings", { siteId }, orgA)).toMatchObject({ code: "NOT_FOUND", ok: false });
                expect(await rpc(client, "clients:exportCsv", { runId }, orgA)).toMatchObject({ code: "NOT_FOUND", ok: false });
            }

            expect(await rpc(client, "clients:sites", {}, orgB)).toMatchObject({ code: "FORBIDDEN_SHARD", ok: false });
        });

        it("cannot read the team through better-auth, and may still list and switch its organisations", async () => {
            expect(await authGet(client, "/organization/list-members")).toBe(403);
            expect(await authGet(client, `/organization/list-members?organizationId=${orgA}`)).toBe(403);
            expect(await authGet(client, "/organization/get-full-organization")).toBe(403);
            expect(await authGet(client, `/organization/get-full-organization?organizationId=${orgA}`)).toBe(403);
            expect(await authGet(client, "/organization/list-invitations")).toBe(403);
            expect((await auth(client, "/organization/invite-member", { email: "x@example.com", organizationId: orgA, role: "client" })).status).toBe(403);
            expect(await authGet(client, "/organization/list")).toBe(200);
            expect((await auth(client, "/organization/set-active", { organizationId: orgA })).status).toBe(200);
        });

        it("is served the pages of its own view, and the app's other pages answer (the view sends it back to its own)", async () => {
            for (const path of ["/client", `/client/${a.site[0]}`, "/dashboard", "/team"]) {
                const response = await fetch(`${BASE}${path}`, { headers: { cookie: client.cookie } });

                expect(response.status, path).toBe(200);
            }
        });

        it("reaches neither the MCP server nor the HTTP API with its session", async () => {
            expect((await fetch(`${BASE}/mcp`, { headers: { cookie: client.cookie, origin: BASE }, method: "POST" })).status).toBe(401);
            expect((await fetch(`${BASE}/api/v1/sites`, { headers: { cookie: client.cookie, origin: BASE } })).status).toBe(401);
        });
    });

    describe("every procedure of the app, as a client", () => {
        const ids = (assigned: boolean, foreign: string): Ids => ({ foreign, run: assigned ? a.run[0]! : a.run[1]!, site: assigned ? a.site[0]! : a.site[1]! });

        for (const [path, row] of Object.entries(PROCEDURES)) {
            const shardKey = (): string | undefined => (row.root === true ? undefined : orgA);

            it(`${path}: ${row.client === undefined ? "refused on an assigned site and on an unassigned one" : "served on an assigned site, not found on an unassigned one"}`, async () => {
                const foreign = b.site[0]!;
                const assigned = await rpc(client, path, row.args(ids(true, foreign)), shardKey());
                const unassigned = await rpc(client, path, row.args(ids(false, foreign)), shardKey());

                if (row.client === undefined) {
                    expect(assigned, "assigned").toMatchObject({ code: "FORBIDDEN", ok: false });
                    expect(unassigned, "unassigned").toMatchObject({ code: "FORBIDDEN", ok: false });

                    return;
                }

                expect(assigned.ok, `assigned: ${assigned.message ?? ""}`).toBe(true);

                if (row.client === "open") {
                    expect(unassigned.ok).toBe(true);
                } else {
                    expect(unassigned, "unassigned").toMatchObject({ code: "NOT_FOUND", ok: false });
                }
            });

            it(`${path}: the person it is meant for gets past the guard (the control)`, async () => {
                if (row.control === "none") {
                    return;
                }

                const as = row.control === "platform" ? platform : owner;
                // Ids of another organisation: they name nothing here, so a call that passes the guard answers NOT_FOUND and does no harm.
                const result = await rpc(as, path, row.args({ foreign: b.site[0]!, run: b.run[0]!, site: b.site[0]! }), row.root === true ? undefined : orgA);

                expect(result.ok || !NOT_ALLOWED.has(result.code ?? ""), `${result.code ?? ""}: ${result.message ?? ""}`).toBe(true);
            });
        }
    });

    describe("a client member added to another client, and a client deleted", () => {
        it("adds only a member whose role is exactly client, and gives the second client's websites on top of the first", async () => {
            const other = (await rpc<string>(owner, "client_records:create", { name: `Zweiter ${stamp}` }, orgA)).value ?? "";

            expect(other).not.toBe("");
            expect(await rpc(owner, "clients:addContact", { clientId: other, userId: owner.userId }, orgA)).toMatchObject({ code: "NOT_FOUND", ok: false });
            expect(await rpc(owner, "clients:addContact", { clientId: other, userId: "nobody" }, orgA)).toMatchObject({ code: "NOT_FOUND", ok: false });
            expect((await rpc(owner, "clients:addContact", { clientId: other, userId: client.userId }, orgA)).ok).toBe(true);
            // Again is a no-op, not a second row.
            expect((await rpc(owner, "clients:addContact", { clientId: other, userId: client.userId }, orgA)).ok).toBe(true);

            const contacts = (await rpc<{ contacts: { clientId: string; userId: string }[] }>(owner, "clients:overview", {}, orgA)).value?.contacts ?? [];

            expect(contacts.filter((row) => row.userId === client.userId).map((row) => row.clientId).toSorted()).toEqual([a.client[0]!, other].toSorted());

            // The client's own session cannot add anyone.
            expect(await rpc(client, "clients:addContact", { clientId: other, userId: client.userId }, orgA)).toMatchObject({ ok: false });
            expect((await rpc(owner, "client_records:remove", { clientId: other }, orgA)).value).toMatchObject({ contacts: 1, orphans: [] });
        });

        it("shows who added and who ended a contact's access on the client, newest first, and who joined by invitation, by ids only", async () => {
            type Line = { action: string; actorId: string; at: number; subjectId?: string };

            // An admin of its own: the owner's write budget is spent by the calls above.
            const staff = await signIn(`it-client-staff-${stamp}@example.com`, "Client Staff");

            await addMember(orgA, staff, "admin");

            const own = (await rpc<string>(staff, "client_records:create", { name: `Verlauf ${stamp}` }, orgA)).value ?? "";

            expect((await rpc(staff, "clients:addContact", { clientId: own, userId: client.userId }, orgA)).ok).toBe(true);
            // Again changes nothing and writes nothing.
            expect((await rpc(staff, "clients:addContact", { clientId: own, userId: client.userId }, orgA)).ok).toBe(true);
            expect((await rpc(staff, "clients:removeContact", { clientId: own, userId: client.userId }, orgA)).ok).toBe(true);

            const history = (await rpc<Line[]>(staff, "clients:history", { clientId: own }, orgA)).value ?? [];

            expect(history.map(({ at, ...line }) => line)).toEqual([
                { action: "client.contact_ended", actorId: staff.userId, subjectId: client.userId },
                { action: "client.contact_added", actorId: staff.userId, subjectId: client.userId },
            ]);
            expect(JSON.stringify(history)).not.toContain("example.com");

            const first = (await rpc<Line[]>(staff, "clients:history", { clientId: a.client[0]! }, orgA)).value ?? [];

            expect(first.map((line) => line.action)).toEqual(expect.arrayContaining(["client.invited", "client.joined"]));
            expect(first.find((line) => line.action === "client.joined")).toMatchObject({ actorId: client.userId, subjectId: client.userId });
            expect(first.some((line) => line.action === "client.contact_added")).toBe(false);
            expect(await rpc(staff, "clients:history", { clientId: b.client[0]! }, orgA)).toMatchObject({ code: "NOT_FOUND", ok: false });

            await rpc(staff, "client_records:remove", { clientId: own }, orgA);
        });

        it("leaves a person with no access when the one client they had is deleted, and says who", async () => {
            const lone = `it-client-lone-${stamp}@example.com`;
            const only = (await rpc<string>(owner, "client_records:create", { name: `Allein ${stamp}` }, orgA)).value ?? "";

            expect((await rpc(owner, "sites:update", { clientId: only, siteId: a.site[1] }, orgA)).ok).toBe(true);

            const invitationId = await inviteClient(owner, orgA, agencyName, lone, only);
            const person = await signIn(lone, "Allein");

            expect((await auth(person, "/organization/accept-invitation", { invitationId })).status).toBe(200);
            expect((await rpc<{ sites: { siteId: string }[] }>(person, "clients:sites", {}, orgA)).value?.sites.map((entry) => entry.siteId)).toEqual([a.site[1]]);

            const removed = await rpc<{ orphans: string[]; sites: number }>(owner, "client_records:remove", { clientId: only }, orgA);

            expect(removed.value).toMatchObject({ orphans: [person.userId], sites: 1 });

            const after = await rpc<{ sites: unknown[] }>(person, "clients:sites", {}, orgA);

            expect(after.ok ? after.value?.sites : []).toEqual([]);
            // The website stays with the agency, under no client.
            expect((await rpc<Listed>(owner, "sites:list", {}, orgA)).value?.sites.find((entry) => entry.site._id === a.site[1])?.site.clientId ?? null).toBeNull();
        });
    });

    describe("removing the client", () => {
        it("takes the view away at once, and says so in the feed", async () => {
            expect((await rpc(client, "clients:sites", {}, orgA)).ok).toBe(true);
            expect((await auth(owner, "/organization/remove-member", { memberIdOrEmail: clientEmail, organizationId: orgA })).status).toBe(200);

            expect(await rpc(client, "clients:sites", {}, orgA)).toMatchObject({ code: "FORBIDDEN_SHARD", ok: false });
            expect(await rpc(client, "clients:site", { siteId: a.site[0] }, orgA)).toMatchObject({ ok: false });
            expect(await rpc(client, "clients:run", { runId: a.run[0] }, orgA)).toMatchObject({ ok: false });

            const feed = await rpc<{ entries: { action: string }[] }>(owner, "activity:forOrganization", {}, orgA);

            expect((feed.value?.entries ?? []).map((entry) => entry.action)).toContain("client.removed");
            expect((await rpc<{ contacts: unknown[] }>(owner, "clients:overview", {}, orgA)).value?.contacts).toEqual([]);
        });
    });
});
