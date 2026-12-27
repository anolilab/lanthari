import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as checkHeader from "../../lunora/check-header";
import { callEngineLoginTest } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as siteLogins from "../../lunora/site-logins";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { allRows, recordLogs } from "../support/leaks";

/**
 * Where the secret header goes on "Login testen": in the body of the signed request to the engine's `/login-test`, exactly once, for a confirmed site whose owner has
 * made the value, over a link that may carry a secret and to an engine with a secret. Never for any other site, link or engine, and the value is in no place a result,
 * the feed, a table or a log line can be read. The proof of the domain (`lib/verify.ts`) sends none, on purpose.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const PASSWORD = "Pw-LOGIN-HEADER-91ac-ünï!";
const NAME = "X-Lanthari-Check";

interface Sent {
    body: string;
    path: string;
}

const sent: Sent[] = [];
const tokens = new Map<string, string>();
const logged: string[] = [];
/** Where the fake site's own requests land: the proof of the domain reads these addresses, and the test looks at the headers they carried. */
const siteRequests: { header: string | undefined; url: string }[] = [];
const engine = { answer: (): unknown => ({ outcome: "ok" }) };

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        sent.push({ body: typeof init?.body === "string" ? init.body : "", path: url.pathname });

        return Response.json(engine.answer());
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const headers = new Headers(init?.headers);

    siteRequests.push({ header: headers.get(NAME) ?? undefined, url: url.href });

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = (engineUrl: string, engineSecret = "e".repeat(40)) =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: engineSecret, ENGINE_URL: engineUrl },
        fetch: network,
        functions: {
            "activity:recordSystem": activity.recordSystem,
            "check_header:current": checkHeader.current,
            "check_header:ensure": checkHeader.ensure,
            "check_header:replace": checkHeader.replace,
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

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
    sent.length = 0;
    logged.length = 0;
    siteRequests.length = 0;
    tokens.clear();
    engine.answer = () => ({ outcome: "ok" });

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

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 4; round += 1) {
        await t.scheduler.advance(1000);
    }
};

/** An Agency site that is verified, with a stored login, with or without the check header's value made. */
const withLogin = async (engineUrl: string, { engineSecret, made = true }: { engineSecret?: string; made?: boolean } = {}) => {
    const t = (current = harness(engineUrl, engineSecret));

    await recordLogs(t, logged);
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
        username: "tester@kunde.example.de",
    });

    const value = made ? (await t.action(checkHeader.get, { siteId })).value : undefined;

    await settle(t);
    sent.length = 0;
    logged.length = 0;

    return { siteId, t, value };
};

const bodies = (): { checkHeader?: unknown; credentials?: unknown; url?: string }[] => sent.filter((entry) => entry.path === "/login-test").map((entry) => JSON.parse(entry.body) as { checkHeader?: unknown });

describe("the login test of a verified site", () => {
    it("carries the header exactly once in the request to the engine, and keeps its value out of the result, every table, the feed and the log", async () => {
        const { siteId, t, value } = await withLogin("https://engine.test");

        await expect(t.action(siteLogins.test, { siteId })).resolves.toStrictEqual({ result: "ok" });

        const asked = sent.filter((entry) => entry.path === "/login-test");

        expect(asked).toHaveLength(1);
        expect(JSON.parse(asked[0]!.body)).toMatchObject({ checkHeader: { name: NAME, value }, credentials: { password: PASSWORD }, url: `https://${HOST}` });
        // Exactly once: one field, one occurrence of the value in the whole body.
        expect(asked[0]!.body.split(value!)).toHaveLength(2);

        const everything = [...Object.values(await allRows(t)), logged.join("\n"), JSON.stringify(await t.query(activity.forSite, { siteId })), JSON.stringify(await t.query(siteLogins.get, { siteId }))].join("\n");

        expect(logged.length).toBeGreaterThan(0);
        expect(everything).toContain("login.tested");
        expect(everything).not.toContain(value);
        expect(everything).not.toContain(PASSWORD);
    });

    it("sends the new value after a rotation, and never the old one", async () => {
        const { siteId, t, value } = await withLogin("https://engine.test");
        const rotated = await t.action(checkHeader.rotate, { siteId });

        sent.length = 0;
        await t.action(siteLogins.test, { siteId });

        expect(bodies()[0]).toMatchObject({ checkHeader: { value: rotated.value } });
        expect(sent[0]?.body).not.toContain(value);
    });

    it("sends none while the owner has not made the value, and the test does not make it", async () => {
        const { siteId, t } = await withLogin("https://engine.test", { made: false });

        await expect(t.action(siteLogins.test, { siteId })).resolves.toStrictEqual({ result: "ok" });

        expect(bodies()).toHaveLength(1);
        expect(bodies()[0]).not.toHaveProperty("checkHeader");
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);
    });

    it("sends nothing at all over a link that may not carry a secret, and to an engine with no secret to sign with", async () => {
        const plain = await withLogin("http://engine.test");

        await expect(plain.t.action(siteLogins.test, { siteId: plain.siteId })).resolves.toStrictEqual({ result: "unavailable" });
        expect(sent).toStrictEqual([]);

        const keyless = await withLogin("https://engine.test", { engineSecret: "" });

        await expect(keyless.t.action(siteLogins.test, { siteId: keyless.siteId })).resolves.toStrictEqual({ result: "unavailable" });
        expect(sent).toStrictEqual([]);
    });

    it("sends no login test at all, so no header, once the proof of the domain is lost", async () => {
        const { siteId, t } = await withLogin("https://engine.test");

        await t.run(async (ctx) => {
            const site = await ctx.db.query("sites").first();

            await ctx.db.patch("sites", site!._id, { verification: { ...site!.verification, state: "pending" } } as never);
        });
        sent.length = 0;

        await expect(t.action(siteLogins.test, { siteId })).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(sent).toStrictEqual([]);
    });

    it("still tests the login, with no header and only a fixed code in the log, when the value cannot be read", async () => {
        const { siteId, t, value } = await withLogin("https://engine.test");

        await t.run(async (ctx) => {
            const row = await ctx.db.query("site_check_headers").first();

            await ctx.db.patch("site_check_headers", row!._id, { sealed: "v2.00000000.not-a-sealed-text" });
        });

        await expect(t.action(siteLogins.test, { siteId })).resolves.toStrictEqual({ result: "ok" });
        expect(bodies()).toHaveLength(1);
        expect(bodies()[0]).not.toHaveProperty("checkHeader");
        expect(logged.join("\n")).toContain("SECRET_UNREADABLE");
        expect(logged.join("\n")).not.toContain(value);
    });

    it("takes only a fixed code from the engine: an answer that quotes the value is no result and is stored nowhere", async () => {
        const { siteId, t, value } = await withLogin("https://engine.test");

        engine.answer = () => ({ outcome: `ok ${value}` });

        await expect(t.action(siteLogins.test, { siteId })).resolves.toStrictEqual({ result: "unavailable" });
        expect([...Object.values(await allRows(t)), logged.join("\n"), JSON.stringify(await t.query(activity.forSite, { siteId }))].join("\n")).not.toContain(value);
    });
});

describe("the proof of the domain", () => {
    it("sends no check header to the site, though the value exists for a site that is already confirmed", async () => {
        const { siteId, t, value } = await withLogin("https://engine.test");

        siteRequests.length = 0;
        vi.setSystemTime(Date.now() + 3_600_000);
        // A new proof of an already confirmed site: it fetches the site's own pages, and none of them carries the header.
        await t.action(verification.check, { siteId });

        expect(siteRequests.length).toBeGreaterThan(0);
        expect(siteRequests.every(({ header }) => header === undefined)).toBe(true);
        expect(JSON.stringify(siteRequests)).not.toContain(value);
    });
});

describe(callEngineLoginTest, () => {
    const credentials = { loginUrl: `https://${HOST}/anmelden`, password: PASSWORD, successCheck: { kind: "url-prefix" as const, value: "/konto" }, username: "tester@kunde.example.de" };
    const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";
    const recording = (): { fetchFn: Fetch; seen: string[] } => {
        const seen: string[] = [];
        const fetchFn: Fetch = async (_url, init) => {
            seen.push(String(init?.body));

            return Response.json({ outcome: "ok" });
        };

        return { fetchFn, seen };
    };

    it("sends the header as the other signed routes do, and nothing else of it", async () => {
        const { fetchFn, seen } = recording();

        await expect(callEngineLoginTest(fetchFn, "https://engine.test", { checkHeader: { name: NAME, value: VALUE }, credentials, url: `https://${HOST}` }, "a-secret")).resolves.toBe("ok");
        expect(JSON.parse(seen[0]!)).toStrictEqual({ checkHeader: { name: NAME, value: VALUE }, credentials, url: `https://${HOST}` });
    });

    it("leaves the field out without a header and drops one that is not of the shape the engine takes", async () => {
        const { fetchFn, seen } = recording();

        await callEngineLoginTest(fetchFn, "https://engine.test", { credentials, url: `https://${HOST}` }, "a-secret");
        await callEngineLoginTest(fetchFn, "https://engine.test", { checkHeader: { name: NAME, value: "short" }, credentials, url: `https://${HOST}` }, "a-secret");
        await callEngineLoginTest(fetchFn, "https://engine.test", { checkHeader: undefined, credentials, url: `https://${HOST}` }, "a-secret");

        expect(seen).toHaveLength(3);
        expect(seen.every((body) => !body.includes("checkHeader") && !body.includes("short"))).toBe(true);
    });

    it("sends nothing, header or not, without a secret to sign with", async () => {
        const { fetchFn, seen } = recording();

        await expect(callEngineLoginTest(fetchFn, "https://engine.test", { checkHeader: { name: NAME, value: VALUE }, credentials, url: `https://${HOST}` }, undefined)).resolves.toBe("unavailable");
        await expect(callEngineLoginTest(fetchFn, "https://engine.test", { checkHeader: { name: NAME, value: VALUE }, credentials, url: `https://${HOST}` }, "")).resolves.toBe("unavailable");
        expect(seen).toStrictEqual([]);
    });
});
