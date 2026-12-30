import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as checkHeader from "../../lunora/check-header";
import { isCheckHeaderValue, newCheckHeaderValue, SEAL_KIND } from "../../lunora/lib/check-header";
import { API_ROUTES, apiAllows, can, mcpAllows, PERMISSIONS } from "../../lunora/lib/permissions";
import { open } from "../../lunora/lib/secret-box";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { allRows, recordLogs } from "../support/leaks";

/**
 * The secret header of a verified site: who may read and replace it, how it is stored, what a rotation writes down, and that no output of the
 * service (a stored row, a query, the feed, the site, a log line, an error) carries the value. The value is a canary here: every place a value of
 * the service can come out of is searched for it.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u4" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const client = { ...owner, orgRole: "client", userId: "u5" };
const KEY = "d".repeat(40);
const HOST = "kunde.example.de";

const tokens = new Map<string, string>();
const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = (identity: Record<string, unknown> = owner, env: Record<string, unknown> = { DATA_ENCRYPTION_KEY: KEY }) =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", ...env },
        fetch: network,
        functions: {
            "activity:recordSystem": activity.recordSystem,
            "check_header:current": checkHeader.current,
            "check_header:ensure": checkHeader.ensure,
            "check_header:replace": checkHeader.replace,
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
        } as never,
        shardKey: ORG,
    }).withIdentity(identity);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;
const logged: string[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
    tokens.clear();
    logged.length = 0;

    for (const method of ["debug", "error", "info", "log", "warn"] as const) {
        vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
            logged.push(parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "));
        });
    }
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const failure = async (work: Promise<unknown>): Promise<{ code?: string; message?: string }> => {
    try {
        await work;

        return {};
    } catch (error) {
        return error as { code?: string; message?: string };
    }
};

/** A site of an Agency organisation; verified unless `verify` is false. */
const site = async (t: Harness, { host = HOST, verify = true }: { host?: string; verify?: boolean } = {}) => {
    await recordLogs(t, logged);
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de" });

    if (verify) {
        tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });
    }

    return siteId;
};

describe("the value", () => {
    it("is 32 random bytes as base64url, 43 characters, and always of the shape the engine takes", () => {
        const values = new Set(Array.from({ length: 50 }, () => newCheckHeaderValue()));

        expect(values.size).toBe(50);

        for (const value of values) {
            expect(value).toMatch(/^[\w-]{43}$/);
            expect(isCheckHeaderValue(value)).toBe(true);
        }

        expect(isCheckHeaderValue("short")).toBe(false);
        expect(isCheckHeaderValue("a".repeat(65))).toBe(false);
        expect(isCheckHeaderValue("a".repeat(31) + "!")).toBe(false);
        expect(isCheckHeaderValue(undefined)).toBe(false);
    });
});

describe("who may read and replace it", () => {
    it("lets the owner and an admin read it, made on the first call and the same afterwards", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const first = await t.action(checkHeader.get, { siteId });
        const again = await t.action(checkHeader.get, { siteId });
        const byAdmin = await t.withIdentity(admin).action(checkHeader.get, { siteId });

        expect(first).toMatchObject({ createdAt: Date.now(), name: "X-Lanthari-Check", rotatedAt: null });
        expect(isCheckHeaderValue(first.value)).toBe(true);
        expect(again).toEqual(first);
        expect(byAdmin).toEqual(first);
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(1);
    });

    it("refuses a member, a viewer, a client, an MCP client and an API key, for both procedures", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const agent = { ...owner, mcpClient: "oauth:client", mcpScopes: "lanthari:read lanthari:write" };
        const key = { ...owner, apiClient: "key:k1", apiScopes: "read run" };

        for (const identity of [member, viewer, client, agent, key]) {
            for (const procedure of [checkHeader.get, checkHeader.rotate]) {
                expect((await failure(t.withIdentity(identity).action(procedure, { siteId }))).code, JSON.stringify(identity)).toBe("FORBIDDEN");
            }
        }

        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);
    });

    it("is an action of owners and admins alone, and no MCP tool or API route reaches it", () => {
        expect(PERMISSIONS["checkHeader.manage"]).toEqual(["owner", "admin"]);

        for (const role of ["member", "viewer", "client"]) {
            expect(can(role, "checkHeader.manage"), role).toBe(false);
        }

        expect(mcpAllows("lanthari:read lanthari:write", "checkHeader.manage")).toBe(false);
        expect(apiAllows("read run", "checkHeader.manage")).toBe(false);
        expect(API_ROUTES.map((route) => route.action)).not.toContain("checkHeader.manage");
    });

    it("refuses a site whose domain is not confirmed with a code the screen words, and a site of another organisation or none", async () => {
        const t = (current = harness());
        const unverified = await site(t, { host: "unbestaetigt.example.de", verify: false });

        for (const procedure of [checkHeader.get, checkHeader.rotate]) {
            expect(await failure(t.action(procedure, { siteId: unverified }))).toMatchObject({ code: "UNPROCESSABLE", message: "check-header: not-verified" });
        }

        const foreign = await t.run((ctx) =>
            ctx.db.insert("sites", {
                address: "https://fremd.example.de",
                cadence: "weekly",
                createdAt: 1,
                createdBy: "u9",
                host: "fremd.example.de",
                language: "de",
                minAlertSeverity: "low",
                name: "Fremd",
                organizationId: "org_2",
                paused: false,
                recipients: [],
                verification: { state: "verified", token: "T" },
            }),
        );

        expect((await failure(t.action(checkHeader.get, { siteId: foreign }))).message).toBe("check-header: not-verified");
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);
    });

    it("says it cannot store the value where the server has no key, and makes no row", async () => {
        const t = (current = harness(owner, {}));
        const siteId = await site(t);

        expect((await failure(t.action(checkHeader.get, { siteId }))).code).toBe("SERVICE_UNAVAILABLE");
        expect((await failure(t.action(checkHeader.rotate, { siteId }))).code).toBe("SERVICE_UNAVAILABLE");
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);
    });
});

describe("how it is stored", () => {
    it("is sealed, under its own kind and the site id, and the row holds nothing readable", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const { value } = await t.action(checkHeader.get, { siteId });
        const [row] = await t.run((ctx) => ctx.db.query("site_check_headers").collect());

        expect(row?.sealed).toMatch(/^v2\.[0-9a-f]{8}\./);
        expect(JSON.stringify(row)).not.toContain(value);
        expect(await open({ env: { DATA_ENCRYPTION_KEY: KEY } }, SEAL_KIND, String(siteId), row!.sealed)).toBe(value);
        // Another kind or another site does not open it.
        expect(await open({ env: { DATA_ENCRYPTION_KEY: KEY } }, "site-login", String(siteId), row!.sealed)).toBeUndefined();
        expect(await open({ env: { DATA_ENCRYPTION_KEY: KEY } }, SEAL_KIND, "another-site", row!.sealed)).toBeUndefined();
    });

    it("is one value when two first calls come at once", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const [one, two] = await Promise.all([t.action(checkHeader.get, { siteId }), t.withIdentity(admin).action(checkHeader.get, { siteId })]);

        expect(one.value).toBe(two.value);
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(1);
    });

    it("is erased with its site and with its organisation", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.action(checkHeader.get, { siteId });
        await t.mutation(sites.remove, { siteId });
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);

        const other = await site(t, { host: "zweite.example.de" });

        await t.action(checkHeader.get, { siteId: other });
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);
    });

    it("stays when the proof of ownership is lost, and is not read for a run until the proof is back", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.action(checkHeader.get, { siteId });
        await t.run(async (ctx) => {
            const row = await ctx.db.get("sites", siteId);

            await ctx.db.patch("sites", siteId, { verification: { ...row!.verification, state: "lost" } });
        });

        expect(await t.run((ctx) => ctx.runQuery(checkHeader.current as never, { organizationId: ORG, siteId } as never))).toEqual({ state: "unverified" });
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(1);
    });
});

describe("rotating it", () => {
    it("replaces the value at once, keeps when it was made, and says who and when in the feed without the value", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const before = await t.action(checkHeader.get, { siteId });

        vi.setSystemTime(new Date("2026-12-22T10:00:00Z"));

        const after = await t.withIdentity(admin).action(checkHeader.rotate, { siteId });

        expect(after.value).not.toBe(before.value);
        expect(isCheckHeaderValue(after.value)).toBe(true);
        expect(after).toMatchObject({ createdAt: before.createdAt, rotatedAt: Date.now() });
        expect(await t.action(checkHeader.get, { siteId })).toEqual(after);

        const entry = (await t.query(activity.forSite, { siteId })).find((row) => row.action === "check_header.rotated");

        expect(entry).toMatchObject({ actorId: "u4", meta: {}, subjectId: String(siteId), subjectType: "site" });
        expect(JSON.stringify(await t.query(activity.forOrganization, {}))).not.toContain(before.value);
        expect(JSON.stringify(await t.query(activity.forOrganization, {}))).not.toContain(after.value);
    });

    it("makes the first value when there was none, and writes a rotation entry for that", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const made = await t.action(checkHeader.rotate, { siteId });

        expect(await t.action(checkHeader.get, { siteId })).toEqual(made);
        expect((await t.query(activity.forSite, { siteId })).filter((row) => row.action === "check_header.rotated")).toHaveLength(1);
    });

    it("writes one entry when the value is first made, none for a look at it, and says who", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.action(checkHeader.get, { siteId });
        await t.withIdentity(admin).action(checkHeader.get, { siteId });
        await t.action(checkHeader.get, { siteId });

        const entries = (await t.query(activity.forSite, { siteId })).filter((row) => row.action.startsWith("check_header"));

        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ action: "check_header.created", actorId: "u1", meta: {} });
    });

    it("rotated twice, makes a new value each time, answers the one that is stored, and leaves one row and one entry for each rotation", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const first = await t.action(checkHeader.get, { siteId });
        const second = await t.action(checkHeader.rotate, { siteId });

        expect(await t.action(checkHeader.get, { siteId })).toEqual(second);

        vi.setSystemTime(new Date("2026-12-22T10:00:00Z"));

        const third = await t.withIdentity(admin).action(checkHeader.rotate, { siteId });

        expect(await t.action(checkHeader.get, { siteId })).toEqual(third);
        expect(new Set([first.value, second.value, third.value]).size).toBe(3);
        expect(third).toMatchObject({ createdAt: first.createdAt, rotatedAt: Date.now() });
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(1);
        expect((await t.query(activity.forSite, { siteId })).filter((row) => row.action === "check_header.rotated")).toHaveLength(2);
    });
});

describe("what leaves the server", () => {
    /** Every place a value of the service can come out of: every table of the schema, the queries, the feed, the site, and what `ctx.log` and the console got. */
    const outputs = async (t: Harness, siteId: unknown): Promise<Record<string, string>> => {
        const id = siteId as never;

        return {
            ...(await allRows(t)),
            activityOrganisation: JSON.stringify(await t.query(activity.forOrganization, {})),
            activitySite: JSON.stringify(await t.query(activity.forSite, { siteId: id })),
            logs: logged.join("\n"),
            siteGet: JSON.stringify(await t.query(sites.get, { siteId: id })),
            siteList: JSON.stringify(await t.query(sites.list, {})),
        };
    };

    it("never carries the value in a stored row, a query, the feed, the site or console output, whichever way it was made and replaced", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const made = await t.action(checkHeader.get, { siteId });
        const replaced = await t.action(checkHeader.rotate, { siteId });

        await t.action(checkHeader.get, { siteId });

        const found = await outputs(t, siteId);

        for (const [name, text] of Object.entries(found)) {
            expect(text, name).not.toContain(made.value);
            expect(text, name).not.toContain(replaced.value);
        }

        // The sealed row, the feed entry and the log line are there: the search is not empty, and it covers every table.
        expect(found["table:site_check_headers"]).toContain("sealed");
        expect(found["activityOrganisation"]).toContain("check_header.rotated");
        expect(found["logs"]).toContain("check_header.rotated");
        expect(Object.keys(found).filter((name) => name.startsWith("table:")).length).toBeGreaterThan(30);
    });

    it("has nothing of the value in an error, whichever way the call fails", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const { value } = await t.action(checkHeader.get, { siteId });
        const unverified = await site(t, { host: "unbestaetigt.example.de", verify: false });
        const failures = [await failure(t.action(checkHeader.get, { siteId: unverified })), await failure(t.withIdentity(viewer).action(checkHeader.get, { siteId })), await failure(t.withIdentity(member).action(checkHeader.rotate, { siteId }))];

        for (const one of failures) {
            expect(JSON.stringify({ code: one.code, message: one.message })).not.toContain(value);
        }
    });

    it("fails when the value does reach a place, so the search proves something", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const { value } = await t.action(checkHeader.get, { siteId });

        // The deliberate leaks: a feed entry that names the value, and a console line (the harness's own `ctx.log` writes nowhere, so only console output is searched). The checks above must catch exactly these.
        await t.run((ctx) => ctx.db.insert("saas_activity", { action: "check_header.rotated", actorId: "u1", createdAt: ctx.now, meta: { value }, organizationId: ORG, subjectId: String(siteId), subjectType: "site" } as never));
        console.warn(`value ${value}`);
        await t.run((ctx) => ctx.log.warn("leak", { value }));

        const found = await outputs(t, siteId);

        expect(found["table:saas_activity"]).toContain(value);
        // Both the console and `ctx.log` are searched.
        expect(found["logs"].split(value).length).toBeGreaterThan(2);
    });

    it("is not an exported table, and the export's scope lists it among the tables it leaves out", async () => {
        const { EXPORTED_TABLE_NAMES, NOT_EXPORTED_TABLES } = await import("../../lunora/lib/data-export-scope");

        expect(EXPORTED_TABLE_NAMES).not.toContain("site_check_headers");
        expect(NOT_EXPORTED_TABLES.map((table) => table.name)).toContain("site_check_headers");
    });
});
