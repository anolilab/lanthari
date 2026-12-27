import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { TERMS_VERSION } from "../../src/lib/terms-version";
import { apiAllows, can, mcpAllows } from "../../lunora/lib/permissions";
import { maskUsername, checkLoginInput, sameOriginAddress } from "../../lunora/lib/site-login";
import { open } from "../../lunora/lib/secret-box";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as siteLogins from "../../lunora/site-logins";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u4" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const KEY = "d".repeat(40);
/** A password nobody would pick by chance: every output of the service is searched for it. */
const PASSWORD = "Pw-LEAK-CANARY-7f3a9c1e-ünï!";
const USERNAME = "tester.canary@kunde.example.de";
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
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "site_logins:setCheck": siteLogins.setCheck,
            "site_logins:store": siteLogins.store,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
        } as never,
        shardKey: ORG,
    }).withIdentity(identity);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:00Z"));
    tokens.clear();
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

const code = async (work: Promise<unknown>): Promise<{ code?: string; message?: string }> => {
    try {
        await work;

        return {};
    } catch (error) {
        return error as { code?: string; message?: string };
    }
};

/** An Agency organisation with one verified site. */
const agencySite = async (t: Harness, plan = "agency", host = HOST) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de" });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });

    return siteId;
};

const input = (siteId: never, overrides: Record<string, unknown> = {}) => ({
    assuranceGiven: true,
    loginUrl: `https://${HOST}/anmelden`,
    password: PASSWORD,
    paths: ["/konto", "/konto/bestellungen"],
    siteId,
    successCheck: { kind: "url-prefix" as const, value: "/konto" },
    username: USERNAME,
    ...overrides,
});

describe("the checks on what a person types", () => {
    const origin = `https://${HOST}`;
    const base = { loginUrl: `${origin}/login`, password: "x", paths: ["/konto"], successCheck: { kind: "url-prefix" as const, value: "/konto" }, username: "u" };

    it("takes a login page and paths on the site's own origin over https", () => {
        expect(checkLoginInput(origin, base)).toMatchObject({ ok: true, value: { loginUrl: `${origin}/login`, paths: ["/konto"] } });
        expect(checkLoginInput(origin, { ...base, paths: [`${origin}/konto?x=1`, "/konto?x=1", "/b"] })).toMatchObject({ ok: true, value: { paths: ["/konto?x=1", "/b"] } });
    });

    it("refuses another origin, another scheme, credentials in the address and a protocol-relative one", () => {
        for (const loginUrl of ["https://evil.example/login", `http://${HOST}/login`, `https://u:p@${HOST}/login`, `//evil.example/login`, `https://${HOST}.evil.example/login`, "javascript:alert(1)"]) {
            expect(checkLoginInput(origin, { ...base, loginUrl })).toEqual({ ok: false, problem: "login-url" });
        }

        for (const path of ["https://evil.example/konto", "//evil.example/konto", "http://kunde.example.de/konto"]) {
            expect(checkLoginInput(origin, { ...base, paths: [path] })).toEqual({ ok: false, problem: "paths" });
        }
    });

    it("takes at most ten pages, and at least one", () => {
        expect(checkLoginInput(origin, { ...base, paths: Array.from({ length: 10 }, (_, index) => `/p${index}`) }).ok).toBe(true);
        expect(checkLoginInput(origin, { ...base, paths: Array.from({ length: 11 }, (_, index) => `/p${index}`) })).toEqual({ ok: false, problem: "paths" });
        expect(checkLoginInput(origin, { ...base, paths: [] })).toEqual({ ok: false, problem: "paths" });
    });

    it("refuses empty details and a success check that leaves the site", () => {
        expect(checkLoginInput(origin, { ...base, password: "" })).toEqual({ ok: false, problem: "credentials" });
        expect(checkLoginInput(origin, { ...base, username: "  " })).toEqual({ ok: false, problem: "credentials" });
        expect(checkLoginInput(origin, { ...base, successCheck: { kind: "url-prefix", value: "https://evil.example/" } })).toEqual({ ok: false, problem: "success-check" });
        expect(checkLoginInput(origin, { ...base, successCheck: { kind: "selector", value: "#abmelden" } })).toMatchObject({ ok: true });
        expect(sameOriginAddress(`http://${HOST}`, `http://${HOST}/x`)).toBeUndefined();
    });

    it("masks a username as its first character and the domain", () => {
        expect(maskUsername("jane.doe@shop.example")).toBe("j***@shop.example");
        expect(maskUsername("tester")).toBe("t***");
        expect(maskUsername("@")).toBe("@***");
    });
});

describe("storing a login", () => {
    it("seals the details for the site: they open for that site and no other, and the row holds no readable value", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));

        const rows = await t.run((ctx) => ctx.db.query("site_logins").collect());

        expect(rows).toHaveLength(1);

        const row = rows[0]!;

        expect(JSON.stringify(row)).not.toContain(PASSWORD);
        expect(JSON.stringify(row)).not.toContain(USERNAME);
        expect(row.maskedUsername).toBe("t***@kunde.example.de");
        expect(JSON.parse((await open({ env: { DATA_ENCRYPTION_KEY: KEY } }, "site-login", String(siteId), row.sealed)) ?? "{}")).toStrictEqual({ password: PASSWORD, username: USERNAME });
        // Another site's id, another kind: the blob does not open.
        await expect(open({ env: { DATA_ENCRYPTION_KEY: KEY } }, "site-login", "another-site", row.sealed)).resolves.toBeUndefined();
        await expect(open({ env: { DATA_ENCRYPTION_KEY: KEY } }, "alert-channel", String(siteId), row.sealed)).resolves.toBeUndefined();
    });

    it("refuses to save without the assurance, however the request asks, and stores nothing", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        expect(await code(t.action(siteLogins.set, input(siteId as never, { assuranceGiven: false })))).toMatchObject({ code: "VALIDATION_ERROR", message: "login: assurance" });
        // A request that leaves the field out never gets as far as the action.
        const { assuranceGiven: _left, ...without } = input(siteId as never);

        expect((await code(t.action(siteLogins.set, without as never))).code).toBeDefined();
        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });

    it("refuses the write itself when the assurance is not true", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);
        const stored = await code(
            t.run((ctx) =>
                ctx.runMutation(siteLogins.store, {
                    assuranceGiven: false,
                    createdBy: "u1",
                    loginUrl: `https://${HOST}/anmelden`,
                    maskedUsername: "t***",
                    organizationId: ORG,
                    paths: ["/konto"],
                    sealed: "sealed",
                    siteId,
                    successCheck: { kind: "url-prefix", value: "/konto" },
                } as never),
            ),
        );

        expect(stored.code).toBe("VALIDATION_ERROR");
        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });

    it("records who gave the assurance, when, and under which version of the terms, from the server and not from the request", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never, { assuranceAt: 1, assuranceBy: "someone-else", assuranceTermsVersion: "1999-01-01" }));

        const [row] = await t.run((ctx) => ctx.db.query("site_logins").collect());

        expect(row).toMatchObject({ assuranceAt: Date.now(), assuranceBy: "u1", assuranceTermsVersion: TERMS_VERSION });
    });

    it("leaves a login saved before the assurance was asked for in use", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.run((ctx) =>
            ctx.db.insert("site_logins", {
                createdBy: "u1",
                loginUrl: `https://${HOST}/anmelden`,
                maskedUsername: "t***",
                organizationId: ORG,
                paths: ["/konto"],
                sealed: "sealed",
                siteId,
                successCheck: { kind: "url-prefix", value: "/konto" },
                updatedAt: 1,
            } as never),
        );

        expect(await t.run((ctx) => ctx.runQuery(siteLogins.forRun, { organizationId: ORG, siteId }))).toMatchObject({ sealed: "sealed" });
    });

    it("replaces the details of a site instead of adding a second row", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        await t.action(siteLogins.set, input(siteId as never, { paths: ["/konto"], username: "other@kunde.example.de" }));

        const rows = await t.run((ctx) => ctx.db.query("site_logins").collect());

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ maskedUsername: "o***@kunde.example.de", paths: ["/konto"] });
    });

    it("refuses a login page on another origin and says only the field, never the value", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);
        const refused = await code(t.action(siteLogins.set, input(siteId as never, { loginUrl: "https://evil.example/login" })));

        expect(refused).toMatchObject({ code: "VALIDATION_ERROR", message: "login: login-url" });
        expect(JSON.stringify(refused)).not.toContain(PASSWORD);
        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });

    it("needs a verified site, the plan, and the server's key", async () => {
        const t = (current = harness());
        const pending = await agencySite(t);
        const unverified = await t.mutation(sites.create, { address: "neu.example.de", cadence: "weekly", language: "de" });

        expect((await code(t.action(siteLogins.set, input(unverified as never, { loginUrl: "https://neu.example.de/anmelden" })))).code).toBe("UNPROCESSABLE");
        expect(pending).toBeDefined();

        const pro = (current = harness());
        const proSite = await agencySite(pro, "pro", "pro.example.de");

        expect((await code(pro.action(siteLogins.set, input(proSite as never, { loginUrl: "https://pro.example.de/anmelden" })))).code).toBe("PLAN_LIMIT");

        const keyless = (current = harness(owner, {}));
        const keylessSite = await agencySite(keyless, "agency", "key.example.de");

        expect((await code(keyless.action(siteLogins.set, input(keylessSite as never, { loginUrl: "https://key.example.de/anmelden" })))).code).toBe("SERVICE_UNAVAILABLE");
        expect((await keyless.query(siteLogins.get, { siteId: keylessSite })).available).toBe(false);
    });

    it("does not write a row for a site that is not verified, even when `set` looked before the proof was lost", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

        const siteId = await t.mutation(sites.create, { address: "neu.example.de", cadence: "weekly", language: "de" });
        const stored = await code(
            t.run((ctx) =>
                ctx.runMutation(siteLogins.store, {
                    assuranceGiven: true,
                    createdBy: "u1",
                    loginUrl: "https://neu.example.de/anmelden",
                    maskedUsername: "t***@kunde.example.de",
                    organizationId: ORG,
                    paths: ["/konto"],
                    sealed: "sealed",
                    siteId,
                    successCheck: { kind: "url-prefix", value: "/konto" },
                } as never),
            ),
        );

        expect(stored.code).toBe("UNPROCESSABLE");
        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });

    it("lets an owner and an admin manage it, and refuses a member and a viewer", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));

        for (const who of [member, viewer]) {
            const other = t.withIdentity(who);

            expect((await code(other.action(siteLogins.set, input(siteId as never)))).code).toBe("FORBIDDEN");
            expect((await code(other.query(siteLogins.get, { siteId }))).code).toBe("FORBIDDEN");
            expect((await code(other.mutation(siteLogins.remove, { siteId }))).code).toBe("FORBIDDEN");
        }

        expect((await t.withIdentity(admin).query(siteLogins.get, { siteId })).login?.maskedUsername).toBe("t***@kunde.example.de");
    });

    it("refuses a caller whose organisation's shard is not the one the site is stored on", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));

        const stranger = t.withIdentity({ activeOrganizationId: "org_2", orgRole: "owner", userId: "u9" });

        expect((await code(stranger.query(siteLogins.get, { siteId }))).code).toBe("FORBIDDEN");
    });

    it("does not hand over, change or remove the login of a site that says it belongs to another organisation, though it is stored on the caller's shard", async () => {
        const t = (current = harness());

        await agencySite(t);

        const other = await t.run((ctx) =>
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
                verification: { state: "verified", token: "t" },
            }),
        );

        expect((await code(t.query(siteLogins.get, { siteId: other }))).code).toBe("NOT_FOUND");
        expect((await code(t.action(siteLogins.set, input(other as never)))).code).toBe("NOT_FOUND");
        expect((await code(t.mutation(siteLogins.remove, { siteId: other }))).code).toBe("NOT_FOUND");
    });
});

describe("who may reach logins", () => {
    it("is for owners and admins only, and never for an MCP client or an API key, whatever its scopes", () => {
        expect(["owner", "admin", "member", "viewer"].filter((role) => can(role, "logins.manage"))).toEqual(["owner", "admin"]);
        expect(mcpAllows("lanthari:read lanthari:write", "logins.manage")).toBe(false);
        expect(apiAllows("read run", "logins.manage")).toBe(false);
    });
});

describe("what leaves the server", () => {
    /** Every place a value of the service can come out of: queries, the activity feed, the site and the stored rows. */
    const outputs = async (t: Harness, siteId: unknown): Promise<Record<string, string>> => {
        const id = siteId as never;
        const tables = ["sites", "site_logins", "site_pages", "saas_activity", "runs", "run_reports", "finding_states", "org_settings", "alert_channels"] as const;
        const rows = Object.fromEntries(await Promise.all(tables.map(async (table) => [`table:${table}`, JSON.stringify(await t.run((ctx) => ctx.db.query(table).collect()))])));

        return {
            ...rows,
            activityOrganisation: JSON.stringify(await t.query(activity.forOrganization, {})),
            activitySite: JSON.stringify(await t.query(activity.forSite, { siteId: id })),
            login: JSON.stringify(await t.query(siteLogins.get, { siteId: id })),
            siteGet: JSON.stringify(await t.query(sites.get, { siteId: id })),
            siteList: JSON.stringify(await t.query(sites.list, {})),
        };
    };

    it("never carries the password or the username, in any query, the feed, or a stored row", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        await t.mutation(siteLogins.remove, { siteId });
        await t.action(siteLogins.set, input(siteId as never));

        const found = await outputs(t, siteId);

        for (const [name, text] of Object.entries(found)) {
            expect(text, name).not.toContain(PASSWORD);
            expect(text, name).not.toContain("LEAK-CANARY");
            expect(text, name).not.toContain(USERNAME);
        }

        // The masked username and the feed's entries are there: the search is not empty.
        expect(found["login"]).toContain("t***@kunde.example.de");
        expect(found["activityOrganisation"]).toContain("login.set");
        expect(found["activityOrganisation"]).toContain("login.removed");
    });

    it("has nothing of the password in an error, whichever way the call fails", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);
        const failures = [
            await code(t.action(siteLogins.set, input(siteId as never, { loginUrl: "https://evil.example/" }))),
            await code(t.action(siteLogins.set, input(siteId as never, { paths: [] }))),
            await code(t.action(siteLogins.set, input(siteId as never, { successCheck: { kind: "url-prefix", value: "https://evil.example/" } }))),
            await code(t.withIdentity(viewer).action(siteLogins.set, input(siteId as never))),
            await code(harness(owner, {}).action(siteLogins.set, input(siteId as never))),
        ];

        for (const failure of failures) {
            expect(JSON.stringify({ code: failure.code, message: failure.message })).not.toContain("LEAK-CANARY");
        }
    });

    it("fails when the password does reach a table, so the search proves something", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        // The deliberate leak: a feed entry that names the password. The check above must catch exactly this.
        await t.run((ctx) => ctx.db.insert("saas_activity", { action: "login.set", actorId: "u1", createdAt: ctx.now, meta: { password: PASSWORD }, organizationId: ORG, subjectId: String(siteId), subjectType: "site" } as never));

        const found = await outputs(t, siteId);

        expect(Object.values(found).some((text) => text.includes(PASSWORD))).toBe(true);
    });
});

describe("when the details are erased", () => {
    it("erases them when the owner removes them, and says so in the feed without the details", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        await t.mutation(siteLogins.remove, { siteId });

        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
        expect((await t.query(activity.forSite, { siteId })).find((entry) => entry.action === "login.removed")?.meta).toEqual({ reason: "owner" });
    });

    it("erases them with the site", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        await t.mutation(sites.remove, { siteId });

        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });

    it("erases them when the proof of ownership is lost, and a new proof does not bring them back", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        // The proof disappears from the site: the first miss waits, the second loses it.
        tokens.clear();
        await t.run((ctx) => ctx.runMutation(sites.recordVerification, { ok: false, organizationId: ORG, siteId }));
        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(1);
        await t.run((ctx) => ctx.runMutation(sites.recordVerification, { ok: false, organizationId: ORG, siteId }));

        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
        expect((await t.query(activity.forSite, { siteId })).find((entry) => entry.action === "login.removed")?.meta).toEqual({ reason: "verification-lost" });

        await t.run((ctx) => ctx.runMutation(sites.recordVerification, { method: "meta", ok: true, organizationId: ORG, siteId }));
        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });

    it("erases them when the plan no longer includes logins", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "pro" }));

        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
        expect((await t.query(activity.forSite, { siteId })).find((entry) => entry.action === "login.removed")?.meta).toEqual({ reason: "downgrade" });
    });

    it("erases them with the organisation", async () => {
        const t = (current = harness());
        const siteId = await agencySite(t);

        await t.action(siteLogins.set, input(siteId as never));

        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));

        expect(await t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
    });
});
