import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { isLoginLinkAllowed } from "../../lunora/lib/engine";
import { loginForRun } from "../../lunora/lib/login-run";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as siteLogins from "../../lunora/site-logins";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/**
 * A run with a stored login: where the password goes and where it does not. It is in the engine request's body when the link may carry it,
 * and nowhere else: not in a stored report, a run, the feed, a log line, or the body of a request to a link that may not.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const PASSWORD = "Pw-RUN-CANARY-91ac-ünï!";
const USERNAME = "run.canary@kunde.example.de";

interface Sent {
    body: string;
    path: string;
}

const sent: Sent[] = [];
const engine = { login: "wrong-credentials" as string | undefined, status: 200, timedOut: false };
const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        sent.push({ body: typeof init?.body === "string" ? init.body : "", path: url.pathname });

        if (engine.status !== 200) {
            return new Response("down", { status: engine.status });
        }

        return url.pathname === "/login-test" ? Response.json({ outcome: engine.login }) : Response.json({ ...(engine.login === undefined ? {} : { login: { outcome: engine.login, ...(engine.timedOut ? { timedOut: true } : {}) } }), ms: 5, report: report() });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = (engineUrl: string, engineSecret = "e".repeat(40)) =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: engineSecret, ENGINE_URL: engineUrl },
        fetch: network,
        functions: {
            "activity:recordSystem": activity.recordSystem,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "site_logins:forRun": siteLogins.forRun,
            "site_logins:recordResult": siteLogins.recordResult,
            "site_logins:setCheck": siteLogins.setCheck,
            "site_logins:store": siteLogins.store,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "verification:recheck": verification.recheck,
        } as never,
        shardKey: ORG,
    }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:00Z"));
    sent.length = 0;
    tokens.clear();
    engine.login = "wrong-credentials";
    engine.status = 200;
    engine.timedOut = false;
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

const settle = async (t: NonNullable<typeof current>): Promise<void> => {
    for (let round = 0; round < 4; round += 1) {
        await t.scheduler.advance(1000);
    }
};

/** An Agency site with a stored login, and one run started. */
const withLogin = async (engineUrl: string, engineSecret?: string) => {
    const t = (current = harness(engineUrl, engineSecret));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await t.action(siteLogins.set, {
        assuranceGiven: true,
        loginUrl: `https://${HOST}/anmelden`,
        password: PASSWORD,
        paths: ["/konto"],
        siteId,
        successCheck: { kind: "url-prefix", value: "/konto" },
        username: USERNAME,
    });
    await settle(t);

    return { siteId, t };
};

/** Everything stored or shown, searched for what must never be in it. */
const stored = async (t: NonNullable<typeof current>): Promise<string> =>
    JSON.stringify(await Promise.all(["runs", "run_reports", "saas_activity", "sites", "finding_states", "site_pages"].map(async (table) => t.run((ctx) => ctx.db.query(table as "runs").collect()))));

describe("a run with a stored login", () => {
    it("sends the password in the engine request's body over a link that may carry it, and keeps the code of the result", async () => {
        const { siteId, t } = await withLogin("https://engine.test");

        sent.length = 0;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        const check = sent.find((entry) => entry.path === "/check");
        const body = JSON.parse(check?.body ?? "{}") as { login?: { credentials?: { password?: string; username?: string }; paths?: string[] } };

        expect(body.login?.credentials).toMatchObject({ password: PASSWORD, username: USERNAME });
        expect(body.login?.paths).toEqual(["/konto"]);
        expect((await t.query(siteLogins.get, { siteId })).login).toMatchObject({ lastResult: "wrong-credentials" });

        const text = await stored(t);

        expect(text).not.toContain(PASSWORD);
        expect(text).not.toContain("RUN-CANARY");
        expect(text).not.toContain(USERNAME);
    });

    it("does not send the password over a link that is plain http on a network: the engine is told the login was skipped", async () => {
        const { siteId, t } = await withLogin("http://engine.test");

        sent.length = 0;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        const check = sent.find((entry) => entry.path === "/check");

        expect(check?.body).toBeDefined();
        expect(check?.body).not.toContain(PASSWORD);
        expect(check?.body).not.toContain(USERNAME);
        expect(JSON.parse(check?.body ?? "{}")).toMatchObject({ login: { skipped: "unsafe-link" } });
        // A login that made no attempt leaves its last result as it was.
        expect((await t.query(siteLogins.get, { siteId })).login?.lastResult).toBeNull();
    });

    it("holds the password out of a failed run: the code of an engine that is down names nothing", async () => {
        const { siteId, t } = await withLogin("https://engine.test");

        engine.status = 500;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        const text = await stored(t);

        expect(text).toContain("engine_unavailable");
        expect(text).not.toContain(PASSWORD);
        expect(text).not.toContain(USERNAME);
    });

    it("keeps `unavailable` as the result when the engine reached the login and the step gave no answer, and leaves the result alone when the engine could not be reached", async () => {
        const { siteId, t } = await withLogin("https://engine.test");

        engine.login = "unavailable";
        engine.timedOut = true;
        sent.length = 0;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect((await t.query(siteLogins.get, { siteId })).login?.lastResult).toBe("unavailable");

        await t.run(async (ctx) => {
            const row = await ctx.db.query("site_logins").first();

            await ctx.db.patch("site_logins", row!._id, { lastResult: "ok" });
        });
        engine.status = 500;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(sent.filter((entry) => entry.path === "/check")).toHaveLength(2);
        expect((await t.query(siteLogins.get, { siteId })).login?.lastResult).toBe("ok");
    });

    it("tests the login alone for a person, records the code in the feed, and sends only to a link that may carry it", async () => {
        const { siteId, t } = await withLogin("https://engine.test");

        engine.login = "ok";
        sent.length = 0;

        await expect(t.action(siteLogins.test, { siteId })).resolves.toEqual({ result: "ok" });
        expect(sent.map((entry) => entry.path)).toEqual(["/login-test"]);
        expect(JSON.parse(sent[0]?.body ?? "{}")).toMatchObject({ credentials: { password: PASSWORD }, url: `https://${HOST}` });
        expect((await t.query(activity.forSite, { siteId })).find((entry) => entry.action === "login.tested")?.meta).toEqual({ result: "ok" });
        expect(await stored(t)).not.toContain(PASSWORD);

        const keyless = await withLogin("https://engine.test", "");

        sent.length = 0;
        await expect(keyless.t.action(siteLogins.test, { siteId: keyless.siteId })).resolves.toEqual({ result: "unavailable" });
        expect(sent).toEqual([]);

        const plain = await withLogin("http://engine.test");

        sent.length = 0;
        await expect(plain.t.action(siteLogins.test, { siteId: plain.siteId })).resolves.toEqual({ result: "unavailable" });
        expect(sent).toEqual([]);
    });
});

describe("what a run hands to the engine", () => {
    const link = { isDevelopment: false, url: "https://engine.test" };

    it("is nothing for a site whose proof of ownership was lost after the login was stored", async () => {
        const { siteId, t } = await withLogin("https://engine.test");

        expect(await t.run((ctx) => ctx.runQuery(siteLogins.forRun as never, { organizationId: ORG, siteId } as never))).toMatchObject({ loginUrl: `https://${HOST}/anmelden` });

        await t.run(async (ctx) => {
            const site = await ctx.db.get("sites", siteId);

            await ctx.db.patch("sites", siteId, { verification: { ...site!.verification, state: "lost" } });
        });

        expect(await t.run((ctx) => ctx.runQuery(siteLogins.forRun as never, { organizationId: ORG, siteId } as never))).toBeNull();
    });

    it("is not the password when the engine has no secret to check the request with, whether the secret is missing or empty", async () => {
        const { siteId, t } = await withLogin("https://engine.test");
        const handed = async (secret: string | undefined) => t.run((ctx) => loginForRun(ctx as never, ORG, String(siteId), { ...link, secret }));

        expect(await handed("e".repeat(40))).toMatchObject({ credentials: { password: PASSWORD }, paths: ["/konto"] });
        expect(await handed("")).toStrictEqual({ skipped: "unsafe-link" });
        expect(await handed(undefined)).toStrictEqual({ skipped: "unsafe-link" });
    });
});

describe(isLoginLinkAllowed, () => {
    it("allows https, and plain http only on this machine in development", () => {
        expect(isLoginLinkAllowed("https://engine.internal", false)).toBe(true);
        expect(isLoginLinkAllowed("http://127.0.0.1:8090", true)).toBe(true);
        expect(isLoginLinkAllowed("http://localhost:8090", true)).toBe(true);
        expect(isLoginLinkAllowed("http://[::1]:8090", true)).toBe(true);
        // Not in a production build, and never on a network.
        expect(isLoginLinkAllowed("http://127.0.0.1:8090", false)).toBe(false);
        expect(isLoginLinkAllowed("http://engine.internal", true)).toBe(false);
        expect(isLoginLinkAllowed("http://10.0.0.5:8090", true)).toBe(false);
        expect(isLoginLinkAllowed("ftp://engine", true)).toBe(false);
        expect(isLoginLinkAllowed("not a url", true)).toBe(false);
        expect(isLoginLinkAllowed(undefined, true)).toBe(false);
    });
});
