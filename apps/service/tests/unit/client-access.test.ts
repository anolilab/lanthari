import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as clientRecords from "../../lunora/client-records";
import * as clients from "../../lunora/clients";
import { invitationMail } from "../../lunora/lib/account-mail";
import { capsProblem, effectiveCaps } from "../../lunora/lib/client-caps";
import { INVITATION_EXPIRES_SECONDS } from "../../lunora/seats";
import {
    can,
    CLIENT_PROCEDURES,
    isClientRole,
    MAX_CONTACT_CAP_PER_CLIENT,
    MAX_CONTACT_CAP_PER_ORGANIZATION,
    MAX_CONTACTS_PER_CLIENT,
    MAX_CONTACTS_PER_ORGANIZATION,
    PERMISSIONS,
    rolesOf,
} from "../../lunora/lib/permissions";
import * as findings from "../../lunora/findings";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import * as saas from "../../lunora/saas/index";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/* The client role (plan 027) and the clients as records of their own (plan 034): who is a client, what the caps count, who sees which website, and that access ends with the rows. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u2" };
const member = { ...owner, orgRole: "member", userId: "u3" };
const client = { activeOrganizationId: ORG, orgRole: "client", userId: "c1" };

let current: ReturnType<typeof lunoraTest> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

interface World {
    /** The two clients: `a` holds the first website, `b` the second. */
    client: { a: string; b: string };
    run: { a: string; b: string };
    site: { a: string; b: string };
    t: ReturnType<typeof lunoraTest>;
}

/** An Agency organisation with two websites, each under a client of its own, and a finished check on each. */
const world = async (plan = "agency"): Promise<World> => {
    const t = (current = lunoraTest(schema, {
        functions: { "privacy:eraseOrganization": privacy.eraseOrganization, "runs:eraseSiteRuns": runs.eraseSiteRuns, "runs:finish": runs.finish },
        shardKey: ORG,
    }).withIdentity(owner));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const site = { a: "", b: "" };
    const run = { a: "", b: "" };
    const own = { a: "", b: "" };

    for (const key of ["a", "b"] as const) {
        const clientId = await t.mutation(clientRecords.create, { name: `Kunde ${key.toUpperCase()}` });
        const siteId = await t.mutation(sites.create, { address: `${key}.example.de`, cadence: "weekly", clientId, language: "de" });

        own[key] = String(clientId);
        site[key] = String(siteId);
        run[key] = await t.run(async (ctx) => {
            const runId = await ctx.db.insert("runs", {
                findings: [],
                organizationId: ORG,
                siteId,
                siteVerified: true,
                startedAt: ctx.now,
                state: "running",
                trigger: "schedule",
            });

            await ctx.runMutation(runs.finish, {
                organizationId: ORG,
                report: JSON.stringify(report({ findings: [{ observation: "x `y`", ruleId: "r" }] })),
                runId,
            });

            return String(runId);
        });
    }

    return { client: own, run, site, t };
};

/** The invitation as the screen makes it, then its acceptance as the organisation's hook does. */
const accept = async (w: World, email: string, userId: string, clientIds: string[]): Promise<void> => {
    for (const clientId of clientIds) {
        await w.t.mutation(clients.invite, { clientId: clientId as never, email });
    }

    await w.t.run((ctx) => ctx.runMutation(clients.activate, { email, organizationId: ORG, userId }));
};

const asClient = (w: World, identity: Record<string, unknown> = client) => w.t.withIdentity(identity as typeof client);

const seen = async (w: World, identity: Record<string, unknown> = client): Promise<string[]> =>
    (await asClient(w, identity).query(clients.sites, {})).sites.map((entry) => entry.siteId).sort();

/** What a client can read of one website and its latest check: each of the four procedures that name one, as refused or let through. */
const reads = async (w: World, key: "a" | "b", identity: Record<string, unknown> = client): Promise<boolean[]> => {
    const view = asClient(w, identity);
    const refused = async (call: () => Promise<unknown>): Promise<boolean> =>
        call().then(
            () => false,
            (error: { code?: string }) => {
                expect(error.code).toBe("NOT_FOUND");

                return true;
            },
        );

    return Promise.all([
        refused(async () => view.query(clients.site, { siteId: w.site[key] as never })),
        refused(async () => view.query(clients.run, { runId: w.run[key] as never })),
        refused(async () => view.query(clients.findings, { siteId: w.site[key] as never })),
        refused(async () => view.query(clients.exportCsv, { runId: w.run[key] as never })),
    ]);
};

const ALL_REFUSED = [true, true, true, true];
const NONE_REFUSED = [false, false, false, false];

describe("the role", () => {
    it("is a client when the stored role names it, and then only a client: no other role next to it counts", () => {
        expect(isClientRole("client")).toBe(true);
        expect(isClientRole("admin, client")).toBe(true);
        expect(isClientRole("member")).toBe(false);
        expect(isClientRole(undefined)).toBe(false);
        expect(rolesOf("client")).toEqual(["client"]);

        for (const action of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
            expect(can("client", action), action).toBe(false);
            expect(can("client,admin", action), action).toBe(false);
            expect(can("owner,client", action), action).toBe(false);
        }
    });

    it("the allow-list names exactly the procedures that serve a client", () => {
        expect([...CLIENT_PROCEDURES].sort()).toEqual(["clients.exportCsv", "clients.findings", "clients.run", "clients.site", "clients.sites", "saas.me"]);
    });
});

describe("the caps", () => {
    const caps = effectiveCaps();
    const contact = (clientId: string, userId: string) => ({ clientId, userId });
    const invite = (email: string, clientIds: string[], expiresAt = 10) => ({ clientIds, email, expiresAt });

    it("allows MAX_CONTACTS_PER_CLIENT contacts of a client, accepted or still invited, and refuses the next", () => {
        const contacts = Array.from({ length: MAX_CONTACTS_PER_CLIENT - 1 }, (_, index) => contact("k1", `u${String(index)}`));
        const holds = { contacts, invites: [invite("c@x.de", ["k1"])] };

        expect(MAX_CONTACTS_PER_CLIENT).toBe(10);
        expect(capsProblem({ caps, clientId: "k1", holds, now: 1 })).toBe("client");
        expect(capsProblem({ caps, clientId: "k2", holds, now: 1 })).toBeUndefined();
    });

    it("an invitation that lapsed no longer counts, and inviting an address again does not count it twice", () => {
        const contacts = Array.from({ length: MAX_CONTACTS_PER_CLIENT - 1 }, (_, index) => contact("k1", `u${String(index)}`));

        expect(capsProblem({ caps, clientId: "k1", holds: { contacts, invites: [invite("c@x.de", ["k1"], 0)] }, now: 1 })).toBeUndefined();
        expect(
            capsProblem({ caps, clientId: "k1", exceptEmail: "d@x.de", holds: { contacts, invites: [invite("d@x.de", ["k1"])] }, now: 1 }),
        ).toBeUndefined();
    });

    it("allows MAX_CONTACTS_PER_ORGANIZATION people, invitations included", () => {
        const contacts = Array.from({ length: MAX_CONTACTS_PER_ORGANIZATION - 1 }, (_, index) => contact(`k${String(index % 20)}`, `u${String(index)}`));

        expect(MAX_CONTACTS_PER_ORGANIZATION).toBe(100);
        expect(capsProblem({ caps, clientId: "new", holds: { contacts, invites: [] }, now: 1 })).toBeUndefined();
        expect(capsProblem({ caps, clientId: "new", holds: { contacts, invites: [invite("c@x.de", ["k1"])] }, now: 1 })).toBe("organization");
        // A person who is a contact of two clients is one person.
        expect(
            capsProblem({ caps, clientId: "new", holds: { contacts: [...contacts, contact("k99", "u1")], invites: [] }, now: 1 }),
        ).toBeUndefined();
    });

    it("holds to the caps a platform admin set, above or below the defaults", () => {
        const raised = effectiveCaps({ contactCapPerClient: 25, contactCapPerOrganization: 300 });
        const contacts = Array.from({ length: MAX_CONTACTS_PER_CLIENT + 14 }, (_, index) => contact("k1", `u${String(index)}`));
        const holds = { contacts, invites: [] };

        expect(raised).toEqual({ perClient: 25, perOrganization: 300 });
        expect(capsProblem({ caps, clientId: "k1", holds, now: 1 })).toBe("client");
        expect(capsProblem({ caps: raised, clientId: "k1", holds, now: 1 })).toBeUndefined();
        expect(capsProblem({ caps: raised, clientId: "k1", holds: { contacts: [...contacts, contact("k1", "u99")], invites: [] }, now: 1 })).toBe("client");

        const many = Array.from({ length: 150 }, (_, index) => contact(`k${String(index % 20)}`, `p${String(index)}`));

        expect(capsProblem({ caps, clientId: "new", holds: { contacts: many, invites: [] }, now: 1 })).toBe("organization");
        expect(capsProblem({ caps: raised, clientId: "new", holds: { contacts: many, invites: [] }, now: 1 })).toBeUndefined();
        expect(capsProblem({ caps: effectiveCaps({ contactCapPerClient: 1 }), clientId: "k1", holds: { contacts: [contact("k1", "u1")], invites: [] }, now: 1 })).toBe("client");
    });

    it("keeps the defaults for an absent or null cap and never goes above the ceilings or below one", () => {
        expect(effectiveCaps()).toEqual({ perClient: MAX_CONTACTS_PER_CLIENT, perOrganization: MAX_CONTACTS_PER_ORGANIZATION });
        expect(effectiveCaps({ contactCapPerClient: null, contactCapPerOrganization: null })).toEqual(effectiveCaps());
        expect(effectiveCaps({ contactCapPerClient: 0, contactCapPerOrganization: -3 })).toEqual(effectiveCaps());
        expect(effectiveCaps({ contactCapPerClient: 2.5 })).toEqual(effectiveCaps());
        expect(effectiveCaps({ contactCapPerClient: 5000, contactCapPerOrganization: 99_999 })).toEqual({ perClient: MAX_CONTACT_CAP_PER_CLIENT, perOrganization: MAX_CONTACT_CAP_PER_ORGANIZATION });
    });
});

describe("inviting", () => {
    const NOW = Date.parse("2026-12-01T10:00:00Z");
    const EXPIRES = NOW + INVITATION_EXPIRES_SECONDS * 1000;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("holds an invitation for a client, within the plan: Agency only", async () => {
        const w = await world();

        expect((await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: " Kunde@Example.DE " })).expiresAt).toBe(EXPIRES);
        expect(await w.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email: "kunde@example.de", organizationId: ORG }))).toBeNull();
        current?.close();

        const pro = await world("pro");

        await expect(pro.t.mutation(clients.invite, { clientId: pro.client.a as never, email: "kunde@example.de" })).rejects.toMatchObject({
            code: "PLAN_LIMIT",
        });
        await expect(pro.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email: "kunde@example.de", organizationId: ORG }))).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
    });

    it("refuses a bad address, a client that is not there, and anyone but an owner or admin", async () => {
        const w = await world();

        await expect(w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "kein-mail" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

        await w.t.mutation(clientRecords.remove, { clientId: w.client.b as never });
        await expect(w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "k@example.de" })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(w.t.withIdentity(member).mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" })).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
        await expect(asClient(w).mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" })).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
        expect((await w.t.withIdentity(admin).mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" })).expiresAt).toBe(EXPIRES);
    });

    it("stops at ten contacts per client, pending invitations counted, and an address invited again keeps its one hold", async () => {
        const w = await world();

        for (let index = 0; index < MAX_CONTACTS_PER_CLIENT; index += 1) {
            await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: `k${String(index)}@example.de` });
        }

        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k0@example.de" });
        await expect(w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "elf@example.de" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
        expect((await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "elf@example.de" })).expiresAt).toBe(EXPIRES);
        expect((await w.t.query(clients.overview, {})).invites).toHaveLength(MAX_CONTACTS_PER_CLIENT + 1);
    });

    it("stops at 100 people per organisation, invitations included, and the count holds when two invitations race for the last place", async () => {
        const w = await world();
        const third = String(await w.t.mutation(clientRecords.create, { name: "Kunde C" }));

        await w.t.run(async (ctx) => {
            for (let index = 0; index < MAX_CONTACTS_PER_ORGANIZATION - 2; index += 1) {
                await ctx.db.insert("client_contacts", { clientId: third as never, createdAt: ctx.now, organizationId: ORG, userId: `held-${String(index)}` });
            }
        });
        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "a@example.de" });

        const raced = await Promise.allSettled([
            w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "b@example.de" }),
            w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "c@example.de" }),
        ]);
        const refused = raced.filter((entry) => entry.status === "rejected");

        expect(raced.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
        expect(refused).toHaveLength(1);
        expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({ code: "UNPROCESSABLE", message: "contacts: organization" });
        // The address that holds one of the places is renewed, not counted again.
        expect((await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "a@example.de" })).expiresAt).toBe(EXPIRES);
    });

    it("one address invited for two clients keeps both in its one hold, and a lapsed hold starts over", async () => {
        const w = await world();

        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" });
        await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "k@example.de" });

        expect((await w.t.query(clients.overview, {})).invites).toEqual([
            { clientIds: [w.client.a, w.client.b], email: "k@example.de", expiresAt: expect.any(Number) },
        ]);

        await w.t.run(async (ctx) => {
            const row = await ctx.db.query("client_invites").first();

            await ctx.db.patch("client_invites", row!._id, { expiresAt: 1 });
        });
        await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "k@example.de" });

        expect((await w.t.query(clients.overview, {})).invites[0]!.clientIds).toEqual([w.client.b]);
    });

    it("deletes a hold when it lapses, with its address, and keeps one that was renewed or is not over", async () => {
        const w = await world();
        const lapse = async (email: string) =>
            w.t.run(async (ctx) => {
                const row = await ctx.db
                    .query("client_invites")
                    .withIndex("byOrgEmail", (q) => q.eq("organizationId", ORG).eq("email", email))
                    .first();

                await ctx.db.patch("client_invites", row!._id, { expiresAt: 1 });
            });
        const sweep = async (email: string) => w.t.run((ctx) => ctx.runMutation(clients.dropExpired, { email, organizationId: ORG }));
        const invite = async (email: string) => w.t.mutation(clients.invite, { clientId: w.client.a as never, email });

        await invite("abgelaufen@example.de");
        await invite("erneuert@example.de");
        await invite("laeuft@example.de");
        // The first job of a renewed hold fires at the old end: the hold now ends later, so it stays.
        await invite("erneuert@example.de");
        await lapse("abgelaufen@example.de");

        expect(await sweep("abgelaufen@example.de")).toEqual({ dropped: true });
        expect(await sweep("erneuert@example.de")).toEqual({ dropped: false });
        expect(await sweep("laeuft@example.de")).toEqual({ dropped: false });
        expect(await sweep("unbekannt@example.de")).toEqual({ dropped: false });
        expect((await w.t.run((ctx) => ctx.db.query("client_invites").collect())).map((row) => row.email).sort()).toEqual([
            "erneuert@example.de",
            "laeuft@example.de",
        ]);
    });

    it("cancelling takes the hold away, and a hold that lapsed no longer admits the invitation", async () => {
        const w = await world();

        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" });
        await w.t.mutation(clients.cancelInvite, { email: "K@example.de" });
        await expect(w.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email: "k@example.de", organizationId: ORG }))).rejects.toMatchObject({
            code: "FORBIDDEN",
        });

        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" });
        await w.t.run(async (ctx) => {
            const row = await ctx.db.query("client_invites").first();

            await ctx.db.patch("client_invites", row!._id, { expiresAt: 1 });
        });
        await expect(w.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email: "k@example.de", organizationId: ORG }))).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
    });

    it("a hold with no client left admits nothing and grants nothing", async () => {
        const w = await world();

        await w.t.run((ctx) =>
            ctx.db.insert("client_invites", {
                clientIds: [],
                createdAt: ctx.now,
                email: "alt@example.de",
                expiresAt: ctx.now + 100_000,
                invitedBy: "u1",
                organizationId: ORG,
            }),
        );
        await expect(w.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email: "alt@example.de", organizationId: ORG }))).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
        expect(await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "alt@example.de", organizationId: ORG, userId: "c9" }))).toEqual({
            clients: 0,
        });
        expect(await seen(w, { ...client, userId: "c9" })).toEqual([]);
    });
});

describe("what a client sees", () => {
    it("every website of the client they are a contact of, with the agency's branding slot, and nothing of the website's settings", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);

        const view = await asClient(w).query(clients.sites, {});

        expect(view.sites.map((entry) => entry.siteId)).toEqual([w.site.a]);
        expect(Object.keys(view.sites[0]!).sort()).toEqual(["address", "host", "language", "lastRun", "name", "paused", "siteId"]);
        expect(view.branding).toBeNull();
    });

    it("a website added to the client later is seen without a new invitation", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);

        const later = await w.t.mutation(sites.create, { address: "c.example.de", cadence: "weekly", clientId: w.client.a as never, language: "de" });

        expect(await seen(w)).toEqual([w.site.a, String(later)].sort());
    });

    it("reads the site, its history, its report, its statuses and the CSV of a site of its client", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await w.t
            .mutation(findings.setStatus, { anchor: "r|x", note: "intern: ruft den Kunden an", siteId: w.site.a as never, status: "ignored" })
            .catch(() => undefined);

        const view = asClient(w);
        const site = await view.query(clients.site, { siteId: w.site.a as never });
        const run = await view.query(clients.run, { runId: w.run.a as never });
        const csv = await view.query(clients.exportCsv, { runId: w.run.a as never });
        const states = await view.query(clients.findings, { siteId: w.site.a as never });

        expect(site.runs.map((entry) => entry.runId)).toEqual([w.run.a]);
        expect(JSON.parse(run.report)).toHaveProperty("findings");
        expect(csv.filename).toMatch(/^a\.example\.de/);
        // The agency's own name for its customer stays with the agency.
        expect(csv.csv).not.toContain("Kunde A");

        // Only the anchor and the status: no assignee, no note, no author.
        for (const state of states) {
            expect(Object.keys(state).sort()).toEqual(["anchor", "status"]);
        }
    });

    it("refuses a website of another client, its runs, statuses and downloads, as a website that is not there", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);

        expect(await reads(w, "b")).toEqual(ALL_REFUSED);
        expect(await reads(w, "a")).toEqual(NONE_REFUSED);
    });

    it("leaves out a contact, and a website, that say they belong to another organisation, though they are stored on the caller's shard", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        expect(await seen(w)).toEqual([w.site.a]);

        const [contact] = await w.t.run((ctx) => ctx.db.query("client_contacts").collect());

        await w.t.run((ctx) => ctx.db.patch("client_contacts", contact!._id, { organizationId: "org_2" }));
        expect(await seen(w)).toEqual([]);

        await w.t.run((ctx) => ctx.db.patch("client_contacts", contact!._id, { organizationId: ORG }));
        await w.t.run((ctx) => ctx.db.patch("sites", w.site.a as never, { organizationId: "org_2" }));
        expect(await seen(w)).toEqual([]);
    });

    it("a contact of two clients sees the union, and losing one keeps the other", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a, w.client.b]);

        expect(await seen(w)).toEqual([w.site.a, w.site.b].sort());
        expect(await reads(w, "a")).toEqual(NONE_REFUSED);
        expect(await reads(w, "b")).toEqual(NONE_REFUSED);

        expect(await w.t.mutation(clients.removeContact, { clientId: w.client.a as never, userId: "c1" })).toEqual({ remaining: 1 });
        expect(await seen(w)).toEqual([w.site.b]);
        expect(await reads(w, "a")).toEqual(ALL_REFUSED);
    });

    it("refuses everyone who is not a client: staff, an MCP client, an API key, a client of another organisation, a signed-out caller", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);

        for (const identity of [
            owner,
            admin,
            member,
            { ...client, mcpClient: "token:1", mcpScopes: "lanthari:read" },
            { ...client, apiClient: "key:1", apiScopes: "read" },
        ]) {
            await expect(asClient(w, identity).query(clients.sites, {}), JSON.stringify(identity)).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(asClient(w, identity).query(clients.site, { siteId: w.site.a as never })).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        await expect(asClient(w, { ...client, activeOrganizationId: "org_2" }).query(clients.sites, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(w.t.withIdentity(null as never).query(clients.sites, {})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });

    it("is refused every staff procedure it tries", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);

        const view = asClient(w);
        const forbidden = { code: "FORBIDDEN" };

        await expect(view.query(sites.list, {})).rejects.toMatchObject(forbidden);
        await expect(view.query(sites.get, { siteId: w.site.a as never })).rejects.toMatchObject(forbidden);
        await expect(view.query(runs.get, { runId: w.run.a as never })).rejects.toMatchObject(forbidden);
        await expect(view.query(runs.list, { siteId: w.site.a as never })).rejects.toMatchObject(forbidden);
        await expect(view.query(findings.list, { siteId: w.site.a as never })).rejects.toMatchObject(forbidden);
        await expect(view.mutation(findings.setStatus, { anchor: "r|x", siteId: w.site.a as never, status: "fixed" })).rejects.toMatchObject(forbidden);
        await expect(view.query(activity.forOrganization, {})).rejects.toMatchObject(forbidden);
        await expect(view.query(clients.overview, {})).rejects.toMatchObject(forbidden);
        await expect(view.query(clientRecords.list, {})).rejects.toMatchObject(forbidden);
        await expect(view.query(clientRecords.get, { clientId: w.client.a as never })).rejects.toMatchObject(forbidden);
        await expect(view.mutation(clientRecords.create, { name: "Neu" })).rejects.toMatchObject(forbidden);
        await expect(view.mutation(clientRecords.rename, { clientId: w.client.a as never, name: "Neu" })).rejects.toMatchObject(forbidden);
        await expect(view.mutation(clientRecords.remove, { clientId: w.client.a as never })).rejects.toMatchObject(forbidden);
        await expect(view.mutation(clients.removeContact, { clientId: w.client.a as never, userId: "c1" })).rejects.toMatchObject(forbidden);
        await expect(view.mutation(sites.update, { clientId: w.client.b as never, siteId: w.site.a as never })).rejects.toMatchObject(forbidden);
    });

    it("loses the view when the plan is no longer Agency, and gets it back with the plan", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await w.t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "pro" }));
        await expect(asClient(w).query(clients.sites, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(asClient(w).query(clients.run, { runId: w.run.a as never })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await w.t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 3, organizationId: ORG, plan: "agency" }));
        expect((await asClient(w).query(clients.sites, {})).sites).toHaveLength(1);
    });

    it("a plan without client access still lets the owner make clients and put a website under one", async () => {
        const w = await world("pro");

        expect((await w.t.query(clientRecords.list, {})).allowed).toBe(false);
        expect(await w.t.mutation(clientRecords.create, { name: "Kunde C" })).toBeTruthy();
        await expect(w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
    });
});

describe("moving a website to another client", () => {
    it("takes it from the old client's contacts straight away on every procedure, and gives it to the new client's", async () => {
        const w = await world();

        await accept(w, "alt@example.de", "c1", [w.client.a]);
        await accept(w, "neu@example.de", "c2", [w.client.b]);

        const other = { ...client, userId: "c2" };

        expect(await reads(w, "a")).toEqual(NONE_REFUSED);
        expect(await reads(w, "a", other)).toEqual(ALL_REFUSED);

        await w.t.mutation(sites.update, { clientId: w.client.b as never, siteId: w.site.a as never });

        expect(await reads(w, "a")).toEqual(ALL_REFUSED);
        expect(await reads(w, "a", other)).toEqual(NONE_REFUSED);
        expect(await seen(w)).toEqual([]);
        expect(await seen(w, other)).toEqual([w.site.a, w.site.b].sort());
    });

    it("records the client once among the fields of the settings that changed", async () => {
        const w = await world();

        await w.t.mutation(sites.update, { clientId: w.client.b as never, name: "Neuer Name", siteId: w.site.a as never });

        const updated = (await w.t.query(activity.forSite, { siteId: w.site.a as never })).filter((entry) => entry.action === "site.updated").map((entry) => entry.meta["fields"]);

        expect(updated).toStrictEqual([["name", "clientId"]]);
    });

    it("to no client takes it from every client", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await w.t.mutation(sites.update, { clientId: null, siteId: w.site.a as never });

        expect(await reads(w, "a")).toEqual(ALL_REFUSED);

        const row = (await w.t.query(sites.get, { siteId: w.site.a as never })).site;

        expect(row.clientId ?? null).toBeNull();
    });
});

describe("who may set a website's client", () => {
    it("an owner and an admin do, a member does not", async () => {
        const w = await world();
        const member_ = w.t.withIdentity(member);

        await expect(member_.mutation(sites.update, { clientId: w.client.b as never, siteId: w.site.a as never })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(member_.mutation(sites.update, { clientId: null, siteId: w.site.a as never })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(member_.mutation(clientRecords.create, { name: "Neu" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
            member_.mutation(sites.create, { address: "n.example.de", cadence: "weekly", clientId: w.client.a as never, language: "de" }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        await w.t.withIdentity(admin).mutation(sites.update, { clientId: w.client.b as never, siteId: w.site.a as never });
        expect((await w.t.query(sites.get, { siteId: w.site.a as never })).site.clientId).toBe(w.client.b);
    });

    it("a save that sends the website's own client back, as the form does, changes nothing", async () => {
        const w = await world();

        await w.t.withIdentity(admin).mutation(sites.update, { clientId: w.client.a as never, name: "Neuer Name", siteId: w.site.a as never });
        expect((await w.t.query(clientRecords.list, {})).clients).toHaveLength(2);
        expect((await w.t.query(sites.get, { siteId: w.site.a as never })).site).toMatchObject({ clientId: w.client.a, clientName: "Kunde A", name: "Neuer Name" });
    });

    it("another organisation's client, or one that is not there, is refused", async () => {
        const w = await world();

        await w.t.mutation(clientRecords.remove, { clientId: w.client.b as never });
        await expect(w.t.mutation(sites.update, { clientId: w.client.b as never, siteId: w.site.a as never })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
});

describe("what the review found", () => {
    it("a client with a long name does not block the saves of its websites", async () => {
        const w = await world();
        const name = "K".repeat(110);

        await w.t.mutation(clientRecords.rename, { clientId: w.client.a as never, name });
        await w.t.mutation(sites.update, { clientId: w.client.a as never, name: "Neu", siteId: w.site.a as never });
        await expect(w.t.mutation(clientRecords.rename, { clientId: w.client.a as never, name: "K".repeat(121) })).rejects.toMatchObject({
            code: "VALIDATION_ERROR",
        });
        expect((await w.t.query(sites.get, { siteId: w.site.a as never })).site).toMatchObject({ clientId: w.client.a, name: "Neu" });
    });

    it("giving up one client's invitation keeps the hold the address has for another", async () => {
        const w = await world();

        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" });
        await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "k@example.de" });
        await w.t.mutation(clients.cancelInvite, { added: true, clientId: w.client.b as never, email: "k@example.de" });

        expect((await w.t.query(clients.overview, {})).invites.map((entry) => entry.clientIds)).toEqual([[w.client.a]]);
        await w.t.mutation(clients.cancelInvite, { added: true, clientId: w.client.a as never, email: "k@example.de" });
        expect((await w.t.query(clients.overview, {})).invites).toEqual([]);
    });

    describe("inviting an address whose first invitation is still pending", () => {
        /** The screen's two steps with better-auth's answer to the second: refused as "already invited" (`refused`), or the invitation sent again. */
        const reinvite = async (w: World, clientId: string, email: string, refused: boolean) => {
            const held = await w.t.mutation(clients.invite, { clientId: clientId as never, email });

            if (refused) {
                await w.t.mutation(clients.cancelInvite, { added: held.added, clientId: clientId as never, email });
            }

            return held;
        };
        const holds = async (w: World) => (await w.t.query(clients.overview, {})).invites.map((entry) => [entry.email, [...entry.clientIds]]);
        const check = async (w: World, email: string) => w.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email, organizationId: ORG }));

        it("reports whether this call put the client on the hold, and a repeat does not", async () => {
            const w = await world();

            expect(await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "e@example.de" })).toMatchObject({ added: true });
            expect(await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "e@example.de" })).toMatchObject({ added: false });
            expect(await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "e@example.de" })).toMatchObject({ added: true });
        });

        it("keeps the hold when the same client is invited again and better-auth refuses: the first invitation can still be accepted", async () => {
            const w = await world();

            await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "e@example.de" });
            await reinvite(w, w.client.a, "e@example.de", true);

            expect(await holds(w)).toEqual([["e@example.de", [w.client.a]]]);
            expect(await check(w, "e@example.de")).toBeNull();
            expect(await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "e@example.de", organizationId: ORG, userId: "c1" }))).toEqual({ clients: 1 });
            expect(await seen(w, { ...client, userId: "c1" })).toEqual([w.site.a]);
        });

        it("keeps every client the pending invitation names when one of them is invited again and better-auth refuses", async () => {
            const w = await world();

            await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "e@example.de" });
            await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "e@example.de" });
            await reinvite(w, w.client.b, "e@example.de", true);

            expect(await holds(w)).toEqual([["e@example.de", [w.client.a, w.client.b]]]);
            expect(await check(w, "e@example.de")).toBeNull();
            expect(await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "e@example.de", organizationId: ORG, userId: "c1" }))).toEqual({ clients: 2 });
        });

        it("accepting the pending invitation after an invitation for a second client was sent again grants both clients", async () => {
            const w = await world();

            await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "e@example.de" });
            await reinvite(w, w.client.b, "e@example.de", false);

            expect(await holds(w)).toEqual([["e@example.de", [w.client.a, w.client.b]]]);
            expect(await check(w, "e@example.de")).toBeNull();
            expect(await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "e@example.de", organizationId: ORG, userId: "c1" }))).toEqual({ clients: 2 });
            expect(await seen(w, { ...client, userId: "c1" })).toEqual([w.site.a, w.site.b].sort());
        });

        it("gives back only what the failed call added, and a call that added nothing gives back nothing", async () => {
            const w = await world();

            await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "e@example.de" });
            await w.t.mutation(clients.cancelInvite, { clientId: w.client.a as never, email: "e@example.de" });
            await w.t.mutation(clients.cancelInvite, { added: false, clientId: w.client.a as never, email: "e@example.de" });
            expect(await holds(w)).toEqual([["e@example.de", [w.client.a]]]);

            await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "e@example.de" });
            await w.t.mutation(clients.cancelInvite, { added: true, clientId: w.client.b as never, email: "e@example.de" });
            expect(await holds(w)).toEqual([["e@example.de", [w.client.a]]]);
        });
    });
});

describe("the clients' records", () => {
    it("lists them with their websites, contacts and open invitations, and the page of one", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "offen@example.de" });

        const listed = await w.t.query(clientRecords.list, {});

        expect(listed.clients).toEqual([
            { contacts: 1, id: w.client.a, invites: 1, name: "Kunde A", sites: 1 },
            { contacts: 0, id: w.client.b, invites: 0, name: "Kunde B", sites: 1 },
        ]);
        expect((await w.t.query(clientRecords.get, { clientId: w.client.a as never })).sites.map((entry) => entry.id)).toEqual([w.site.a]);
    });

    it("a name is unique per organisation whatever its case and spacing, and a rename shows on the websites", async () => {
        const w = await world();

        await expect(w.t.mutation(clientRecords.create, { name: "  kunde   a " })).rejects.toMatchObject({ code: "CONFLICT" });
        await expect(w.t.mutation(clientRecords.create, { name: "   " })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(w.t.mutation(clientRecords.rename, { clientId: w.client.a as never, name: "KUNDE B" })).rejects.toMatchObject({ code: "CONFLICT" });
        await w.t.mutation(clientRecords.rename, { clientId: w.client.a as never, name: "Kunde Alpha" });

        expect((await w.t.query(sites.get, { siteId: w.site.a as never })).site.clientName).toBe("Kunde Alpha");
        // The same name with other case is its own client: a rename to its own spelling passes.
        await w.t.mutation(clientRecords.rename, { clientId: w.client.a as never, name: "kunde alpha" });
    });

    it("deleting a client leaves its websites without a client, removes its contacts and lapses its invitations, and names who is left with nothing", async () => {
        const w = await world();

        await accept(w, "nur-a@example.de", "c1", [w.client.a]);
        await accept(w, "beide@example.de", "c2", [w.client.a, w.client.b]);
        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "offen@example.de" });
        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "zwei@example.de" });
        await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "zwei@example.de" });

        const result = await w.t.mutation(clientRecords.remove, { clientId: w.client.a as never });

        expect(result).toEqual({ contacts: 2, invites: 2, orphans: ["c1"], sites: 1 });
        expect((await w.t.query(sites.get, { siteId: w.site.a as never })).site.clientId ?? null).toBeNull();
        expect(await reads(w, "a")).toEqual(ALL_REFUSED);
        expect(await reads(w, "a", { ...client, userId: "c2" })).toEqual(ALL_REFUSED);
        expect(await reads(w, "b", { ...client, userId: "c2" })).toEqual(NONE_REFUSED);

        const overview = await w.t.query(clients.overview, {});

        expect(overview.contacts).toEqual([{ clientId: w.client.b, userId: "c2" }]);
        expect(overview.invites.map((entry) => `${entry.email}:${entry.clientIds.length}`)).toEqual(["zwei@example.de:1"]);
        expect(await w.t.run((ctx) => ctx.db.get("sites", w.site.a as never))).toBeTruthy();
        await expect(w.t.run((ctx) => ctx.runQuery(clients.checkInvite, { email: "offen@example.de", organizationId: ORG }))).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
    });

    it("removing a contact takes the client's websites from them and says how many ways in are left", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await expect(w.t.mutation(clients.removeContact, { clientId: w.client.b as never, userId: "c1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(await w.t.mutation(clients.removeContact, { clientId: w.client.a as never, userId: "c1" })).toEqual({ remaining: 0 });
        expect(await reads(w, "a")).toEqual(ALL_REFUSED);
    });
});

describe("access ends with the rows", () => {
    it("accepting adds the clients to those the person has, and drops the hold", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await accept(w, "k@example.de", "c1", [w.client.b]);

        expect(await seen(w)).toEqual([w.site.a, w.site.b].sort());
        expect((await w.t.query(clients.overview, {})).invites).toHaveLength(0);
        expect(await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "k@example.de", organizationId: ORG, userId: "c1" }))).toEqual({ clients: 0 });
    });

    it("removing the client takes the view away at once, even for a session that still carries the role", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        expect(await seen(w)).toHaveLength(1);

        await w.t.run((ctx) => ctx.runMutation(clients.clear, { organizationId: ORG, removed: true, userId: "c1" }));

        expect(await seen(w)).toHaveLength(0);
        expect(await reads(w, "a")).toEqual(ALL_REFUSED);
    });

    it("removing a website takes it from the client's websites; the client and its contacts stay", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a, w.client.b]);
        await w.t.mutation(sites.remove, { siteId: w.site.a as never });
        await w.t.run((ctx) => ctx.runMutation(runs.eraseSiteRuns, { organizationId: ORG, siteId: w.site.a as never }));

        expect(await seen(w)).toEqual([w.site.b]);
        expect((await w.t.query(clients.overview, {})).contacts).toHaveLength(2);
    });

    it("erasing the organisation erases the clients, their contacts and the invitations", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "offen@example.de" });
        await w.t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));

        for (const table of ["clients", "client_contacts", "client_invites"] as const) {
            expect(await w.t.run((ctx) => ctx.db.query(table).collect()), table).toHaveLength(0);
        }
    });
});

describe("the activity feed", () => {
    it("shows owners and admins that a client was invited, signed in and was removed, by ids and counts only", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a, w.client.b]);
        await w.t.run((ctx) => ctx.runMutation(clients.recordSignIn, { organizationId: ORG, userId: "c1" }));
        await w.t.run((ctx) => ctx.runMutation(clients.clear, { organizationId: ORG, removed: true, userId: "c1" }));

        for (const identity of [owner, admin]) {
            const { entries } = await w.t.withIdentity(identity).query(activity.forOrganization, {});
            const mine = entries.filter((entry) => entry.action.startsWith("client."));

            expect(mine.map((entry) => entry.action).sort()).toEqual(["client.contact_ended", "client.contact_ended", "client.invited", "client.invited", "client.joined", "client.joined", "client.removed", "client.signed_in"]);
            expect(JSON.stringify(mine)).not.toContain("example.de");
        }

        const { entries } = await w.t.withIdentity(member).query(activity.forOrganization, {});

        expect(entries.filter((entry) => entry.action.startsWith("client."))).toEqual([]);
    });
});

describe("the history of a client's contacts", () => {
    /** The clock moves a minute with each step, so entries have an order. */
    const steps = (): (() => void) => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));

        return () => vi.setSystemTime(Date.now() + 60_000);
    };

    afterEach(() => {
        vi.useRealTimers();
    });

    it("lists who invited, who joined and who ended whose access, newest first, for the right client, as ids only", async () => {
        const tick = steps();
        const w = await world();

        await w.t.mutation(clients.invite, { clientId: w.client.a as never, email: "k@example.de" });
        tick();
        await w.t.mutation(clients.invite, { clientId: w.client.b as never, email: "j@example.de" });
        tick();
        await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "k@example.de", organizationId: ORG, userId: "c1" }));
        tick();
        await w.t.run((ctx) => ctx.runMutation(clients.activate, { email: "j@example.de", organizationId: ORG, userId: "c2" }));
        tick();
        await w.t.withIdentity(admin).mutation(clients.removeContact, { clientId: w.client.a as never, userId: "c1" });

        const ofA = await w.t.query(clients.history, { clientId: w.client.a as never });
        const ofB = await w.t.query(clients.history, { clientId: w.client.b as never });

        expect(ofA.map(({ at, ...row }) => row)).toEqual([
            { action: "client.contact_ended", actorId: "u2", subjectId: "c1" },
            { action: "client.joined", actorId: "c1", subjectId: "c1" },
            { action: "client.invited", actorId: "u1" },
        ]);
        expect(ofA.map((row) => row.at)).toEqual(ofA.map((row) => row.at).toSorted((x, y) => y - x));
        expect(ofB.map((row) => row.action)).toEqual(["client.joined", "client.invited"]);
        expect(JSON.stringify([ofA, ofB])).not.toContain("example.de");
    });

    it("keeps the last twenty entries", async () => {
        const w = await world();

        await w.t.run(async (ctx) => {
            for (let index = 0; index < 25; index += 1) {
                await ctx.db.insert("saas_activity", { action: "client.contact_added", actorId: "u1", createdAt: ctx.now + index, meta: { clientId: w.client.a }, organizationId: ORG, subjectId: `c${String(index)}`, subjectType: "client" });
            }
        });

        const rows = await w.t.query(clients.history, { clientId: w.client.a as never });

        expect(rows).toHaveLength(20);
        expect(rows[0]?.subjectId).toBe("c24");
    });

    it("is for owners and admins, and refuses a client of another organisation", async () => {
        const w = await world();
        const foreign = await w.t.run((ctx) => ctx.db.insert("clients", { createdAt: ctx.now, name: "Fremd", nameKey: "fremd", organizationId: "org_2" }));

        await w.t.withIdentity(admin).query(clients.history, { clientId: w.client.a as never });

        for (const identity of [member, client, { ...owner, orgRole: "viewer" }]) {
            await expect(w.t.withIdentity(identity as typeof owner).query(clients.history, { clientId: w.client.a as never }), JSON.stringify(identity)).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        await expect(w.t.query(clients.history, { clientId: foreign })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("deleting a client is in the feed with counts only, and its earlier entries are not given to another client", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await accept(w, "j@example.de", "c2", [w.client.b]);

        const before = await w.t.query(clients.history, { clientId: w.client.b as never });

        expect(before.map((row) => `${row.action}:${row.actorId}`).sort()).toEqual(["client.invited:u1", "client.joined:c2"]);
        expect((await w.t.query(clients.history, { clientId: w.client.a as never })).map((row) => row.actorId)).not.toContain("c2");

        await w.t.mutation(clientRecords.remove, { clientId: w.client.a as never });

        const { entries } = await w.t.query(activity.forOrganization, {});
        const deleted = entries.find((entry) => entry.action === "client.deleted");

        expect(deleted).toMatchObject({ actorId: "u1", meta: { contacts: 1, sites: 1 } });
        expect(JSON.stringify(deleted)).not.toContain("example.de");
        expect((await w.t.query(clients.history, { clientId: w.client.b as never })).map((row) => `${row.action}:${row.actorId}`).sort()).toEqual(["client.invited:u1", "client.joined:c2"]);
        await expect(w.t.query(clients.history, { clientId: w.client.a as never })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("a person who goes ends their access to each client they had, by whoever removed them or by the system", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a, w.client.b]);
        await w.t.run((ctx) => ctx.runMutation(clients.clear, { actorId: "c1", organizationId: ORG, removed: true, userId: "c1" }));
        await accept(w, "j@example.de", "c2", [w.client.a]);
        await w.t.run((ctx) => ctx.runMutation(clients.clear, { organizationId: ORG, removed: false, userId: "c2" }));

        const ofA = await w.t.query(clients.history, { clientId: w.client.a as never });
        const ofB = await w.t.query(clients.history, { clientId: w.client.b as never });

        expect(ofA.filter((row) => row.action === "client.contact_ended").map(({ at, ...row }) => row).sort((x, y) => x.subjectId!.localeCompare(y.subjectId!))).toEqual([
            { action: "client.contact_ended", actorId: "c1", subjectId: "c1" },
            { action: "client.contact_ended", actorId: "system", subjectId: "c2" },
        ]);
        expect(ofB.filter((row) => row.action === "client.contact_ended")).toMatchObject([{ actorId: "c1", subjectId: "c1" }]);
    });

    it("a client's entries are found among any number of other entries of the feed", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);
        await w.t.run(async (ctx) => {
            for (let index = 0; index < 500; index += 1) {
                await ctx.db.insert("saas_activity", { action: "run.started", actorId: "system", createdAt: ctx.now + 1 + index, meta: {}, organizationId: ORG, subjectId: w.site.a, subjectType: "site" });
            }
        });

        expect((await w.t.query(clients.history, { clientId: w.client.a as never })).map((row) => row.action).sort()).toEqual(["client.invited", "client.joined"]);
    });

    it("the dashboard's feed leaves the clients' entries to owners and admins", async () => {
        const w = await world();

        await accept(w, "k@example.de", "c1", [w.client.a]);

        const actions = async (identity: typeof owner): Promise<string[]> => (await w.t.withIdentity(identity).query(saas.overview, {})).activity.map((row) => row.action);

        for (const identity of [owner, admin]) {
            expect((await actions(identity)).filter((action) => action.startsWith("client."))).toEqual(expect.arrayContaining(["client.invited", "client.joined"]));
        }

        for (const identity of [member, { ...owner, orgRole: "viewer" }]) {
            expect((await actions(identity as typeof owner)).filter((action) => action.startsWith("client."))).toEqual([]);
        }
    });
});

describe("the invitation", () => {
    it("names the role in the invitee's language, not the stored word", () => {
        expect(invitationMail("de", { link: "https://app/i", organization: "Agentur", role: "client", who: "Ann" }).text).toContain("als Kunde.");
        expect(invitationMail("en", { link: "https://app/i", organization: "Agency", role: "client", who: "Ann" }).text).toContain("as client.");
    });
});
