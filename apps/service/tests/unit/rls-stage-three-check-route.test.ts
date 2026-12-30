import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LUNORA_FUNCTIONS } from "../../lunora/_generated/functions";
import * as publicChecks from "../../lunora/public-checks";
import schema from "../../lunora/schema";
import { hashVisitor } from "../../lunora/lib/visitor-hash";
import { report as reportOf } from "../support/report";

/**
 * The free check and its stored result, through the Worker's own routes (`lunora/http.ts`) and the real internal functions behind them, with the root shard's
 * database underneath. A route that cannot reach a table does not fail here as a throw: `countSafely`, `reuseOf` and `saveOf` swallow it and the visitor still gets
 * an answer. So every case reads the ROWS the call left (the counters, the daily metrics, the snapshot) and what the next call did with them.
 *
 * What is not covered: the engine (a stand-in answers its `/check`), Cloudflare's bot check (a stand-in answers `siteverify`) and the routing of the Worker in front of the
 * router. The request reaches the router the way the runtime hands it over: `app.fetch(request, { __lunoraCtx })`.
 */

vi.mock("cloudflare:workers", () => ({
    env: { BETTER_AUTH_SECRET: "test-secret-of-the-worker", BETTER_AUTH_URL: "https://lanthari.test", ENGINE_SECRET: "engine-secret", ENGINE_URL: "http://engine.test", TURNSTILE_SECRET: "turnstile-secret" },
}));
vi.mock("@tanstack/react-start/server-entry", () => ({ default: { fetch: async () => new Response("app", { status: 200 }) } }));

const { default: app } = await import("../../lunora/http");

const ROOT = "__root__";
const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;

let root: ReturnType<typeof lunoraTest> | undefined;
let engineCalls = 0;
let botAnswer: Record<string, unknown> = {};

type Registered = { kind: "action" | "mutation" | "query" };

/** What the runtime does for `ctx.runMutation(internal.x.y, args)` from an HTTP route: the callee runs with no identity, on the root shard. */
const dispatch = async (reference: { __lunoraRef: string }, args: Record<string, unknown>): Promise<unknown> => {
    const registered = LUNORA_FUNCTIONS[reference.__lunoraRef] as unknown as Registered & object;

    return root!.run((ctx) => (registered.kind === "mutation" ? ctx.runMutation(registered as never, args as never) : registered.kind === "query" ? ctx.runQuery(registered as never, args as never) : ctx.runAction(registered as never, args as never)));
};

const stand = async (input: string, init?: RequestInit): Promise<Response> => {
    if (input.includes("challenges.cloudflare.com")) {
        return Response.json(botAnswer);
    }

    expect(input).toBe("http://engine.test/check");
    engineCalls += 1;
    expect(JSON.parse(String(init?.body))).toMatchObject({ respectRobots: true, url: "https://beispiel.de" });

    return Response.json({ ms: 12, report: reportOf({ findings: [{ observation: "Kein Impressum", ruleId: "R-IMPRESSUM" }] }), robotsApplied: true, startLoaded: true });
};

const call = (path: string, init?: { body?: unknown; ip?: string; method?: string }) =>
    app.fetch(
        new Request(`https://lanthari.test${path}`, {
            ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
            headers: { "cf-connecting-ip": init?.ip ?? "203.0.113.9", "content-type": "application/json" },
            method: init?.method ?? "GET",
        }),
        { __lunoraCtx: { fetch: stand, runAction: dispatch, runMutation: dispatch, runQuery: dispatch } },
    );

const check = (body: Record<string, unknown> = {}, ip?: string) => call("/api/check", { body: { address: "beispiel.de", locale: "de", token: "widget-token", ...body }, ...(ip === undefined ? {} : { ip }), method: "POST" });

/** The counter key of a visitor's address and a window, as the route makes it: the prefix, the keyed hash of the address (never the address) and the window number. */
const counterKey = async (prefix: "pub:d" | "pub:h" | "pub:r", ip: string, windowMs: number) => `${prefix}:${await hashVisitor("test-secret-of-the-worker", ip)}:${String(Math.floor(T0 / windowMs))}`;

const counters = async () => Object.fromEntries((await root!.run((ctx) => ctx.db.query("usage_counters").collect())).map((row) => [row.key, row.count]));
const daily = async () => Object.fromEntries((await root!.run((ctx) => ctx.db.query("daily_counters").collect())).map((row) => [row.metric, row.count]));
const snapshots = () => root!.run((ctx) => ctx.db.query("public_check_snapshots").collect());

beforeEach(() => {
    botAnswer = { action: "free-check", hostname: "lanthari.test", success: true };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    root = lunoraTest(schema, { shardKey: ROOT });
    engineCalls = 0;
});

afterEach(() => {
    root?.close();
    root = undefined;
    vi.useRealTimers();
});

describe("POST /api/check on the root shard", () => {
    it("runs the engine once, takes the four counters, counts the start and the end, stores the snapshot and answers with its link", async () => {
        const response = await check();
        const body = (await response.json()) as { expiresAt: number; origin: string; report: { findings: unknown[] }; reused: boolean; token: string };

        expect(response.status).toBe(200);
        expect(body).toMatchObject({ origin: "https://beispiel.de", reused: false });
        expect(body.report.findings).toHaveLength(1);
        expect(engineCalls).toBe(1);

        // The counters of `abuse.take`: the reuse allowance, the hour, the day and the global month, one each, keyed by the keyed hash of the visitor's address and the window.
        expect(await counters()).toEqual({
            [await counterKey("pub:d", "203.0.113.9", 24 * HOUR)]: 1,
            [`pub:global:2026-12:${String(Math.floor(T0 / (31 * 24 * HOUR)))}`]: 1,
            [await counterKey("pub:h", "203.0.113.9", HOUR)]: 1,
            [await counterKey("pub:r", "203.0.113.9", HOUR)]: 1,
        });
        // The address itself is in no key of the table.
        expect(Object.keys(await counters()).join()).not.toContain("203.0.113.9");
        // The daily metrics of `metrics.increment`: no address, no person, one row per metric.
        expect(await daily()).toEqual({ free_check_finished: 1, free_check_from_other: 1, free_check_started: 1 });

        // The snapshot of `public_checks.save`: the report as the engine made it, behind the link's token, for seven days.
        const stored = await snapshots();

        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({ createdAt: T0, locale: "de", origin: "https://beispiel.de", token: body.token });
        expect(stored[0]!.expiresAt).toBe(body.expiresAt);
        expect(JSON.parse(stored[0]!.json).findings).toHaveLength(1);
    });

    it("counts the kind of page a check was started from, once for a run and once for a stored result, and stores no other value a client sends", async () => {
        for (const from of ["blog", "topic", "https://beispiel.de/geheim", "__proto__", { a: 1 }]) {
            // eslint-disable-next-line no-await-in-loop -- one run, then its stored result
            expect((await check({ from })).status).toBe(200);
        }

        expect(await daily()).toEqual({ free_check_finished: 1, free_check_from_blog: 1, free_check_from_other: 3, free_check_from_topic: 1, free_check_reused: 4, free_check_started: 1 });
    });

    it("answers a second check of the same page from the snapshot: no engine, no new snapshot, the reuse counted, and the visitor's reuse allowance used", async () => {
        const first = (await (await check()).json()) as { token: string };
        const second = (await (await check()).json()) as { reused: boolean; token: string };

        expect(second).toMatchObject({ reused: true, token: first.token });
        expect(engineCalls).toBe(1);
        expect(await snapshots()).toHaveLength(1);
        expect(await daily()).toEqual({ free_check_finished: 1, free_check_from_other: 2, free_check_reused: 1, free_check_started: 1 });

        const counted = await counters();

        expect(counted[await counterKey("pub:r", "203.0.113.9", HOUR)]).toBe(2);
        expect(counted[await counterKey("pub:h", "203.0.113.9", HOUR)]).toBe(1);
    });

    it("refuses a token of another widget or another page before anything runs or is counted", async () => {
        for (const other of [{ action: "sign-in" }, { hostname: "elsewhere.test" }]) {
            botAnswer = { action: "free-check", hostname: "lanthari.test", success: true, ...other };
            // eslint-disable-next-line no-await-in-loop -- each case changes what the stand-in answers
            const response = await check();

            expect(response.status).toBe(403);
            // eslint-disable-next-line no-await-in-loop -- as above
            expect(await response.json()).toEqual({ code: "bot_check_failed" });
        }

        expect(engineCalls).toBe(0);
        expect(await counters()).toEqual({});
        expect(await snapshots()).toHaveLength(0);
    });

    it("keeps one snapshot per page and language, and a second language runs the engine again", async () => {
        await check();
        await check({ locale: "en" });

        expect(engineCalls).toBe(2);
        expect((await snapshots()).map((row) => row.locale).toSorted()).toEqual(["de", "en"]);
    });

    it("refuses a visitor over the hourly limit with 429, and counts nothing for the refused call", async () => {
        const { LIMITS } = await import("../../lunora/lib/public-check-limits");

        for (let index = 0; index < LIMITS.hourPerVisitor; index += 1) {
            // A page of its own each time, so no call is answered from a snapshot.
            // eslint-disable-next-line no-await-in-loop -- the counter must see them one after the other
            expect((await check({ address: `seite${String(index)}.de` }, "198.51.100.7")).status).not.toBe(429);
        }

        const over = await check({ address: "noch-eine.de" }, "198.51.100.7");

        expect(over.status).toBe(429);
        expect(await over.json()).toEqual({ code: "rate_limited" });
        expect((await counters())[await counterKey("pub:h", "198.51.100.7", HOUR)]).toBe(LIMITS.hourPerVisitor);
    });

    it("answers a failed bot check with 403 and writes no row anywhere", async () => {
        const response = await call("/api/check", { body: { address: "beispiel.de", locale: "de" }, method: "POST" });

        expect(response.status).toBe(403);
        expect(await counters()).toEqual({});
        expect(await snapshots()).toHaveLength(0);
        expect(engineCalls).toBe(0);
    });
});

describe("the block list on the check route", () => {
    it("refuses a blocked host (with or without www) with 422 before the engine, a counter or a snapshot, counts it on its own, and checks again after unblockHost", async () => {
        const first = (await (await check()).json()) as { token: string };

        expect(engineCalls).toBe(1);
        expect(await snapshots()).toHaveLength(1);

        // The operator's call: the snapshot of the host goes, the host is on the list.
        expect(await root!.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: "www.beispiel.de" }))).toEqual({ blocked: true, deleted: 1, host: "beispiel.de" });
        expect(await snapshots()).toHaveLength(0);
        expect((await call(`/api/check/${first.token}`)).status).toBe(404);

        const before = await counters();
        const refused = await check();

        expect(refused.status).toBe(422);
        expect(await refused.json()).toEqual({ code: "site_blocked" });
        expect((await check({ address: "https://www.beispiel.de/kontakt" })).status).toBe(422);
        expect(engineCalls).toBe(1);
        expect(await snapshots()).toHaveLength(0);
        expect(await counters()).toEqual(before);
        expect(await daily()).toEqual({ free_check_blocked: 2, free_check_finished: 1, free_check_from_other: 1, free_check_started: 1 });

        await root!.run((ctx) => ctx.runMutation(publicChecks.unblockHost, { host: "beispiel.de" }));

        const again = await check();

        expect(again.status).toBe(200);
        expect(engineCalls).toBe(2);
        expect(await snapshots()).toHaveLength(1);
    });
});

describe("GET /api/check/:token", () => {
    it("opens the stored report for its link, and gives an unknown, a forged and an expired link the same 404", async () => {
        const made = (await (await check()).json()) as { token: string };
        const opened = await call(`/api/check/${made.token}`);

        expect(opened.status).toBe(200);
        expect(await opened.json()).toMatchObject({ locale: "de", origin: "https://beispiel.de", report: { findings: [expect.objectContaining({ ruleId: "R-IMPRESSUM" })] } });

        const [id = "", mac = ""] = made.token.split(".");

        expect((await call(`/api/check/${id}.${"0".repeat(mac.length)}`)).status).toBe(404);
        expect((await call("/api/check/not-a-token")).status).toBe(404);

        // Past its seven days the row is still there until the nightly prune, and the read refuses it.
        vi.setSystemTime(T0 + 8 * 24 * HOUR);

        expect((await call(`/api/check/${made.token}`)).status).toBe(404);
        expect(await snapshots()).toHaveLength(1);
    });
});
