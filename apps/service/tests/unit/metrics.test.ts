import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import crons from "../../lunora/crons";
import { COUNT_FAILED, COUNT_WAIT_MS, countEvent, countFromAction, countSafely } from "../../lunora/lib/count-event";
import { EngineError } from "../../lunora/lib/engine";
import { isDay, isMetric, METRIC_RETENTION_DAYS, metricOfToolCall, METRICS, oldestKeptDay, utcDay } from "../../lunora/lib/metrics";
import { publicCheck } from "../../lunora/lib/public-check";
import type { PublicCheckDeps } from "../../lunora/lib/public-check";
import { MCP_TOOLS } from "../../lunora/mcp/catalog";
import * as metrics from "../../lunora/metrics";
import * as saas from "../../lunora/saas/index";
import schema from "../../lunora/schema";
import { internalMutation, v } from "#lunora/_generated/server.js";
import * as trials from "../../lunora/trials";
import { report } from "../support/report";

/**
 * The daily counters of product events (plan 045, step 2): rows of a metric name, a UTC day and a number, written where an action
 * is claimed, read by platform admins only, and deleted after 400 days. The counts at the call sites of runs and plan changes are in
 * `tests/unit/runs.test.ts`.
 */

const ROOT = "__root__";
const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.UTC(2026, 11, 10, 12);
const admin = { appRole: "admin", userId: "admin_1" };
const owner = { activeOrganizationId: "org_1", orgRole: "owner", userId: "u1" };

let opened: { close: () => void }[] = [];

const root = () => {
    const t = lunoraTest(schema, { functions: { "metrics:increment": metrics.increment }, shardKey: ROOT });

    opened.push(t);

    return t;
};

type Root = ReturnType<typeof root>;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOON);
});

afterEach(() => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
    vi.useRealTimers();
});

const count = (t: Root, metric: (typeof METRICS)[number], at = Date.now()) => t.run((ctx) => ctx.runMutation(metrics.increment, { at, metric }));
const read = (t: Root, from: string, to: string) => t.withIdentity(admin).query(metrics.daily, { from, to });
const rows = (t: Root) => t.run((ctx) => ctx.db.query("daily_counters").collect());

/** Runs the jobs a count queued (a count is its own job on the root shard), then reads the whole table. */
const counted = async (t: Root) => {
    await t.scheduler.advance(1000);

    return (await rows(t)).map(({ count: n, day, metric }) => ({ count: n, day, metric }));
};

describe("the closed set of metrics", () => {
    it("is exactly the events the owner asked for", () => {
        expect([...METRICS]).toEqual([
            "assistant_approved",
            "assistant_call_failed",
            "assistant_call_get_check",
            "assistant_call_get_finding",
            "assistant_call_get_fix_plan",
            "assistant_call_list_sites",
            "assistant_call_set_finding_status",
            "assistant_call_start_check",
            "assistant_call_whoami",
            "assistant_disconnected",
            "assistant_rate_limited",
            "check_failed",
            "check_finished",
            "free_check_blocked",
            "free_check_failed",
            "free_check_finished",
            "free_check_from_blog",
            "free_check_from_check",
            "free_check_from_comparison",
            "free_check_from_home",
            "free_check_from_other",
            "free_check_from_topic",
            "free_check_reused",
            "free_check_robots_blocked",
            "free_check_started",
            "organization_created",
            "plan_changed",
            "sign_up_completed",
            "trial_ended",
            "trial_started",
        ]);
    });

    it("the guard knows the names and nothing else", () => {
        for (const metric of METRICS) {
            expect(isMetric(metric)).toBe(true);
        }

        for (const value of ["", "free_check", "FREE_CHECK_STARTED", "check_finished ", undefined, null, 1, {}]) {
            expect(isMetric(value)).toBe(false);
        }
    });

    it("an unknown name cannot be counted, and no row for it is written", async () => {
        const t = root();

        await expect(t.run((ctx) => ctx.runMutation(metrics.increment, { at: NOON, metric: "page_views" as never }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.run((ctx) => ctx.db.insert("daily_counters", { count: 1, day: "2026-12-10", metric: "page_views" as never }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(await rows(t)).toEqual([]);
    });

    it("the validator of the schema takes each name of the list", async () => {
        const t = root();

        for (const metric of METRICS) {
            await count(t, metric);
        }

        expect((await rows(t)).map((row) => row.metric).sort()).toEqual([...METRICS].sort());
    });
});

describe("the table holds no personal data", () => {
    it("has a metric, a day and a count, and no organisation, user, site, host or address field", () => {
        const table = (schema as unknown as { tables: Record<string, { shape: Record<string, unknown> }> }).tables["daily_counters"];

        expect(Object.keys(table!.shape).sort()).toEqual(["count", "day", "metric"]);
        expect(Object.keys(table!.shape).join(" ")).not.toMatch(/organi[sz]ation|user|person|site|host|address|ip|email|mail|name/i);
    });

    it("is a root table: it has no shard key", () => {
        const table = (schema as unknown as { tables: Record<string, { shardMode: { kind: string } }> }).tables["daily_counters"];

        expect(table!.shardMode).toEqual({ kind: "root" });
    });
});

describe("the day of a count", () => {
    it("is the UTC calendar day: 23:59:59.999 is still the day, 00:00:00.000 is the next", () => {
        expect(utcDay(Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toBe("2026-12-31");
        expect(utcDay(Date.UTC(2027, 0, 1, 0, 0, 0, 0))).toBe("2027-01-01");
        expect(utcDay(Date.UTC(2028, 1, 29, 12))).toBe("2028-02-29");
    });

    it("splits two counts at midnight UTC into two days", async () => {
        const t = root();

        await count(t, "sign_up_completed", Date.UTC(2026, 11, 10, 23, 59, 59, 999));
        await count(t, "sign_up_completed", Date.UTC(2026, 11, 11, 0, 0, 0, 0));

        expect(await read(t, "2026-12-10", "2026-12-11")).toEqual([
            { count: 1, day: "2026-12-10", metric: "sign_up_completed" },
            { count: 1, day: "2026-12-11", metric: "sign_up_completed" },
        ]);
    });

    it("accepts a day only as a real YYYY-MM-DD", () => {
        for (const day of ["2026-12-31", "2028-02-29"]) {
            expect(isDay(day)).toBe(true);
        }

        for (const day of ["2026-02-30", "2026-13-01", "2026-1-1", "20261231", "2026-12-31T00:00", "", "tomorrow"]) {
            expect(isDay(day)).toBe(false);
        }
    });
});

describe("counting", () => {
    it("adds two counts of one metric on one day, and keeps metrics and days apart", async () => {
        const t = root();

        await count(t, "free_check_started");
        await count(t, "free_check_started");
        await count(t, "free_check_finished");
        await count(t, "free_check_started", NOON + DAY);

        expect(await read(t, "2026-12-10", "2026-12-11")).toEqual([
            { count: 1, day: "2026-12-10", metric: "free_check_finished" },
            { count: 2, day: "2026-12-10", metric: "free_check_started" },
            { count: 1, day: "2026-12-11", metric: "free_check_started" },
        ]);
    });

    it("runs on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        opened.push(t);
        await expect(t.run((ctx) => ctx.runMutation(metrics.increment, { at: NOON, metric: "check_finished" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("a tool call of an assistant", () => {
    it("has one counter for each tool of the catalog, and one for failed calls", () => {
        const counters = METRICS.filter((metric) => metric.startsWith("assistant_call_"));

        expect(counters).toEqual([...MCP_TOOLS.map(({ name }) => `assistant_call_${name}`), "assistant_call_failed"].sort());

        for (const { name } of MCP_TOOLS) {
            expect(metricOfToolCall({ ok: true, tool: name })).toBe(`assistant_call_${name}`);
            expect(metricOfToolCall({ ok: false, tool: name })).toBe("assistant_call_failed");
        }

        expect(metricOfToolCall({ ok: false, tool: "unknown" })).toBe("assistant_call_failed");
    });

    it("adds one to the day's counter of its tool, or to the one for failed calls", async () => {
        const t = root();
        const called = (tool: string, ok: boolean) => t.run((ctx) => ctx.runMutation(metrics.toolCalled, { durationMs: 12, ok, tool }));

        await called("start_check", true);
        await called("start_check", true);
        await called("start_check", false);
        await called("unknown", false);

        expect(await read(t, "2026-12-10", "2026-12-10")).toEqual([
            { count: 2, day: "2026-12-10", metric: "assistant_call_failed" },
            { count: 2, day: "2026-12-10", metric: "assistant_call_start_check" },
        ]);
    });

    it("is counted on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        opened.push(t);
        await expect(t.run((ctx) => ctx.runMutation(metrics.toolCalled, { durationMs: 1, ok: true, tool: "whoami" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the platform admin's read", () => {
    it("gives the rows from the first day to the last, both included, oldest first", async () => {
        const t = root();

        for (const [offset, metric] of [[-1, "plan_changed"], [0, "trial_started"], [0, "check_finished"], [1, "trial_ended"], [2, "plan_changed"]] as const) {
            await count(t, metric, NOON + offset * DAY);
        }

        expect(await read(t, "2026-12-10", "2026-12-11")).toEqual([
            { count: 1, day: "2026-12-10", metric: "check_finished" },
            { count: 1, day: "2026-12-10", metric: "trial_started" },
            { count: 1, day: "2026-12-11", metric: "trial_ended" },
        ]);
        expect(await read(t, "2026-12-10", "2026-12-10")).toHaveLength(2);
        expect(await read(t, "2026-11-01", "2026-11-30")).toEqual([]);
    });

    it("answers every row of the longest range when each metric was counted on each day", async () => {
        const t = root();
        const days = METRIC_RETENTION_DAYS + 1;
        const from = utcDay(NOON - (days - 1) * DAY);

        await t.run(async (ctx) => {
            for (let back = 0; back < days; back += 1) {
                await Promise.all(METRICS.map((metric) => ctx.db.insert("daily_counters", { count: 1, day: utcDay(NOON - back * DAY), metric })));
            }
        });

        const all = await read(t, from, utcDay(NOON));

        expect(all).toHaveLength(days * METRICS.length);
        // The newest day is among them: a read that was cut would lose the newest rows first.
        expect(all.filter((row) => row.day === utcDay(NOON))).toHaveLength(METRICS.length);
    });

    it("refuses an organisation's owner and a caller who is not signed in", async () => {
        const t = root();

        await expect(t.withIdentity(owner).query(metrics.daily, { from: "2026-12-10", to: "2026-12-11" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity({ ...owner, appRole: "user" }).query(metrics.daily, { from: "2026-12-10", to: "2026-12-11" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect((t as unknown as Root).query(metrics.daily, { from: "2026-12-10", to: "2026-12-11" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });

    it("refuses a platform admin on an organisation's shard: the rows are on the root", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        opened.push(t);
        await expect(t.withIdentity(admin).query(metrics.daily, { from: "2026-12-10", to: "2026-12-11" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("refuses what is no range of days, and a range longer than the retention", async () => {
        const t = root();

        for (const range of [
            { from: "2026-12-11", to: "2026-12-10" },
            { from: "2026-02-30", to: "2026-03-01" },
            { from: "yesterday", to: "today" },
        ]) {
            await expect(read(t, range.from, range.to)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        }

        await expect(read(t, "2025-01-01", "2026-12-10")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(read(t, "2025-11-05", "2026-12-10")).resolves.toEqual([]);
    });
});

describe("the retention of 400 days", () => {
    it("states the 400 days the plan names, and a nightly cron runs the job", () => {
        expect(METRIC_RETENTION_DAYS).toBe(400);
        expect(crons.jobs().filter((job) => job.functionPath === "metrics:prune").map((job) => job.cron)).toEqual(["0 3 * * *"]);
    });

    it("deletes the rows older than the limit and keeps the ones at it and after it", async () => {
        const t = root();
        const limit = oldestKeptDay(NOON);

        expect(limit).toBe(utcDay(NOON - 400 * DAY));

        await t.run(async (ctx) => {
            await ctx.db.insert("daily_counters", { count: 4, day: utcDay(NOON - 402 * DAY), metric: "sign_up_completed" });
            await ctx.db.insert("daily_counters", { count: 5, day: utcDay(NOON - 401 * DAY), metric: "check_finished" });
            await ctx.db.insert("daily_counters", { count: 6, day: limit, metric: "check_finished" });
            await ctx.db.insert("daily_counters", { count: 7, day: utcDay(NOON - 399 * DAY), metric: "plan_changed" });
            await ctx.db.insert("daily_counters", { count: 8, day: utcDay(NOON), metric: "plan_changed" });
        });

        expect(await t.run((ctx) => ctx.runMutation(metrics.prune, {}))).toEqual({ deleted: 2 });
        expect((await rows(t)).map((row) => row.count).sort()).toEqual([6, 7, 8]);
        expect(await t.run((ctx) => ctx.runMutation(metrics.prune, {}))).toEqual({ deleted: 0 });
    });

    it("hands a full batch on to the next run", async () => {
        const t = root();

        await t.run(async (ctx) => {
            for (let index = 0; index < 200; index += 1) {
                await ctx.db.insert("daily_counters", { count: 1, day: utcDay(NOON - (500 + index) * DAY), metric: "check_finished" });
            }
        });

        expect(await t.run((ctx) => ctx.runMutation(metrics.prune, {}))).toEqual({ deleted: 200 });
        expect(t.scheduler.list().filter((job) => job.functionPath === "metrics:prune")).toHaveLength(1);
    });
});

describe("a count never fails the action it counts", () => {
    it("logs a failed hand-over by its code, never its message, and returns", async () => {
        const warn = vi.fn();
        const error = Object.assign(new Error("secret@example.invalid could not be written"), { code: "INTERNAL" });

        await expect(countSafely({ warn }, "check_finished", () => Promise.reject(error))).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledExactlyOnceWith(COUNT_FAILED, { code: "INTERNAL", metric: "check_finished" });
        expect(COUNT_FAILED).toBe("metrics.count_failed");
        expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    });

    it("also survives a log that throws, and an error that is no object", async () => {
        const warn = vi.fn(() => {
            throw new Error("the log is down");
        });

        await expect(countSafely({ warn }, "plan_changed", async () => Promise.reject(new Error("down")))).resolves.toBeUndefined();
        await expect(countSafely({ warn: vi.fn() }, "plan_changed", () => Promise.reject("text" as never))).resolves.toBeUndefined();
    });

    it("stops waiting after the time it was given, and warns with the code TIMEOUT", async () => {
        const warn = vi.fn();
        const started = Date.now();

        await countSafely({ warn }, "sign_up_completed", () => new Promise(() => undefined), 20);

        expect(Date.now() - started).toBeLessThan(COUNT_WAIT_MS);
        expect(warn).toHaveBeenCalledExactlyOnceWith(COUNT_FAILED, { code: "TIMEOUT", metric: "sign_up_completed" });
    });

    it("a hand-off from an action that fails or never answers is caught: the caller goes on", async () => {
        const warn = vi.fn();
        const failing = { log: { warn }, scheduler: { runAfter: vi.fn().mockRejectedValue(Object.assign(new Error("down"), { code: "UNAVAILABLE" })) } };

        await expect(countFromAction(failing as never, "check_failed")).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledExactlyOnceWith(COUNT_FAILED, { code: "UNAVAILABLE", metric: "check_failed" });

        const throwing = { log: { warn }, scheduler: { runAfter: vi.fn(() => { throw new Error("sync"); }) } };

        await expect(countFromAction(throwing as never, "check_failed")).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(2);
    });

    it("an action hands the count to the root shard at once, with the time it counts", async () => {
        const runAfter = vi.fn(async () => "job");

        await countFromAction({ scheduler: { runAfter } } as never, "check_finished");

        expect(runAfter).toHaveBeenCalledWith(0, expect.objectContaining({ __lunoraRef: "metrics:increment" }), { at: NOON, metric: "check_finished" }, { shardKey: ROOT });
    });

    it("a mutation hands the count to the root shard as a job queued in its own transaction", async () => {
        const runAfter = vi.fn(async () => "job");

        await countEvent({ log: { warn: vi.fn() }, now: NOON, scheduler: { runAfter } } as never, "trial_started");

        expect(runAfter).toHaveBeenCalledWith(0, expect.objectContaining({ __lunoraRef: "metrics:increment" }), { at: NOON, metric: "trial_started" }, { shardKey: ROOT });
    });
});

describe("a plan change is counted where the paid plan moves", () => {
    interface Projection {
        _id: string;
        organizationId: string;
        plan: string;
        planAsOf?: number;
        status: string;
    }

    /** `saas_organizations` is a `.global()` table with no D1 behind it in the harness: a stand-in for its reader and writer, the rest of the context real. */
    const syncWith = (rows: Projection[]) =>
        internalMutation.input({ asOf: v.number(), plan: v.string() }).mutation(async ({ args, ctx }): Promise<unknown> => {
            // A copy, as a read is: the patch below must not change the row this handler already holds.
            const first = async () => (rows[0] === undefined ? null : { ...rows[0] });
            // Under `.rls("required")` the writer of `ctx.db` is guarded, and the function's step finds the unguarded one under a symbol that the spread of an object drops. The stand-in keeps
            // the guarded methods (a table the step does not cover is still refused) and hangs an unguarded copy under that symbol for the tables it does cover.
            const unwrap = Symbol.for("lunora.ctxdb.rls-unwrap");
            const unguarded = ((ctx.db as unknown as Record<symbol, typeof ctx.db | undefined>)[unwrap] ?? ctx.db) as typeof ctx.db;
            const standInOver = (base: typeof ctx.db) => ({
                // The function's policy step reads and writes the table through the writer under `ctx.db`, not through the facade: the stand-in is on both.
                get: async (name: string, id: string) => (name === "saas_organizations" ? (rows.find((row) => row._id === id) ?? null) : base.get(name as never, id as never)),
                patch: async (name: string, id: string, patch: Record<string, unknown>) => {
                    if (name === "saas_organizations") {
                        Object.assign(rows.find((row) => row._id === id) ?? {}, patch);

                        return;
                    }

                    await base.patch(name as never, id as never, patch as never);
                },
                findFirst: async (name: string, options: never) => (name === "saas_organizations" ? first() : base.findFirst(name as never, options)),
                saas_organizations: { findFirst: first },
            });
            const db = Object.defineProperty({ ...ctx.db, ...standInOver(ctx.db) }, unwrap, { value: { ...unguarded, ...standInOver(unguarded) } });

            // Enumerable: the policy step of the function builds its own context from the own enumerable properties of this one.
            return (saas.syncOrganizationPlan as unknown as { handler: (ctx: unknown, args: unknown) => Promise<unknown> }).handler(Object.create(ctx, { db: { enumerable: true, value: db } }), {
                asOf: args.asOf,
                organizationId: "org_1",
                plan: args.plan,
            });
        });
    const plans = async (t: Root) => (await counted(t)).filter((row) => row.metric === "plan_changed");

    it("counts a change once, not the same plan again, an older version, or the first sync to Free", async () => {
        const t = root();
        const sync = syncWith([{ _id: "p1", organizationId: "org_1", plan: "free", status: "active" }]);
        const push = (asOf: number, plan: string) => t.run((ctx) => ctx.runMutation(sync, { asOf, plan }));

        await push(1, "free");
        expect(await plans(t)).toEqual([]);

        await push(2, "pro");
        expect(await plans(t)).toEqual([{ count: 1, day: "2026-12-10", metric: "plan_changed" }]);

        // The provider delivers the event again, and an older version arrives late.
        await push(2, "pro");
        await push(1, "free");
        expect(await plans(t)).toEqual([{ count: 1, day: "2026-12-10", metric: "plan_changed" }]);

        await push(3, "free");
        expect(await plans(t)).toEqual([{ count: 2, day: "2026-12-10", metric: "plan_changed" }]);
    });

    it("counts nothing for a deleted organisation", async () => {
        const t = root();
        const sync = syncWith([{ _id: "p1", organizationId: "org_1", plan: "free", status: "deleted" }]);

        await t.run((ctx) => ctx.runMutation(sync, { asOf: 2, plan: "pro" }));

        expect(await plans(t)).toEqual([]);
    });
});

describe("a trial is counted where it is claimed", () => {
    const begin = (t: Root, organizationId: string, userId: string) => t.run((ctx) => ctx.runMutation(trials.start, { locale: "de", organizationId, userId }));
    const metric = async (t: Root, name: string) => (await counted(t)).filter((row) => row.metric === name).reduce((sum, row) => sum + row.count, 0);

    it("counts a trial that began once: the same organisation, or a second organisation of the same owner, asking again begins none", async () => {
        const t = root();

        expect(await begin(t, "org_1", "u1")).toEqual({ started: true });
        expect(await begin(t, "org_1", "u1")).toEqual({ started: false });
        expect(await begin(t, "org_2", "u1")).toEqual({ started: false });
        expect(await metric(t, "trial_started")).toBe(1);

        expect(await begin(t, "org_3", "u3")).toEqual({ started: true });
        expect(await metric(t, "trial_started")).toBe(2);
    });

    it("counts the end of a trial once when its end job runs twice, and not at all when the end has moved", async () => {
        const t = root();
        const endsAt = NOON + 14 * DAY;

        await begin(t, "org_1", "u1");
        vi.setSystemTime(endsAt + 120_000);
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt, organizationId: "org_1" }));
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt, organizationId: "org_1" }));
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt: endsAt + 1, organizationId: "org_1" }));

        expect(await metric(t, "trial_ended")).toBe(1);
    });
});

describe("a trial's end is counted once, and not for a deleted organisation", () => {
    const begin = (t: Root, organizationId: string, userId: string) => t.run((ctx) => ctx.runMutation(trials.start, { locale: "de", organizationId, userId }));
    const ends = async (t: Root) => (await counted(t)).filter((row) => row.metric === "trial_ended").reduce((sum, row) => sum + row.count, 0);

    it("an admin's end, an extension and the end that follows count one end", async () => {
        const t = root();

        await begin(t, "org_1", "u1");
        await t.withIdentity(admin).mutation(trials.adminEnd, { organizationId: "org_1" });
        expect(await ends(t)).toBe(1);

        const { endsAt } = await t.withIdentity(admin).mutation(trials.adminExtend, { days: 3, organizationId: "org_1" });

        vi.setSystemTime(endsAt + 120_000);
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt, organizationId: "org_1" }));

        expect(await ends(t)).toBe(1);
    });

    it("a trial of an organisation that was deleted is not counted, whichever way it ends", async () => {
        const t = root();

        await begin(t, "org_1", "u1");
        await begin(t, "org_2", "u2");
        await t.run((ctx) => trials.markDeleted(ctx as never, "org_1"));
        await t.run((ctx) => trials.markDeleted(ctx as never, "org_2"));
        await t.withIdentity(admin).mutation(trials.adminEnd, { organizationId: "org_1" });

        const endsAt = NOON + 14 * DAY;

        vi.setSystemTime(endsAt + 120_000);
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt, organizationId: "org_2" }));

        expect(await ends(t)).toBe(0);
    });
});

describe("the free check is counted once it reaches the engine", () => {
    const input = { address: "beispiel.de", from: "blog" as const, ip: "1.2.3.4", locale: "de" as const, token: "t" };
    const output = { ms: 1, report: report() };
    const run = async (overrides: Partial<PublicCheckDeps>) => {
        const events: string[] = [];
        const result = await publicCheck(input, {
            allow: async () => true,
            check: async () => output,
            count: async (metric) => {
                events.push(metric);
            },
            killed: false,
            hashVisitor: async (visitor: string) => visitor,
            monthKey: "2026-12",
            verifyBot: async () => true,
            ...overrides,
        });

        return { events, result };
    };

    it("counts started and finished for a check that answered", async () => {
        const { events, result } = await run({});

        expect(result.ok).toBe(true);
        expect(events).toEqual(["free_check_started", "free_check_from_blog", "free_check_finished"]);
    });

    it("counts started and failed for a check the engine could not make", async () => {
        for (const error of [new EngineError("site_unreachable", "x"), new EngineError("engine_refused", "x"), new Error("down")]) {
            const { events } = await run({ check: async () => Promise.reject(error) });

            expect(events).toEqual(["free_check_started", "free_check_from_blog", "free_check_failed"]);
        }
    });

    it.each(["robots_blocked", "robots_unreadable"] as const)("counts started and robots blocked, in one counter, and not failed, for a site whose robots.txt keeps the checker out (%s)", async (code) => {
        const { events, result } = await run({ check: async () => Promise.reject(new EngineError(code)) });

        expect(result).toEqual({ code, ok: false, status: 422 });
        expect(events).toEqual(["free_check_started", "free_check_from_blog", "free_check_robots_blocked"]);
    });

    it("counts nothing for a request that never reached the engine", async () => {
        for (const overrides of [
            { killed: true },
            { verifyBot: async () => false },
            { allow: async (key: string) => !key.startsWith("pub:h:") },
            { allow: async (key: string) => !key.startsWith("pub:d:") },
            { allow: async (key: string) => !key.startsWith("pub:global:") },
        ]) {
            expect((await run(overrides)).events).toEqual([]);
        }

        expect((await publicCheck({ ...input, address: "localhost" }, { allow: async () => true, check: async () => output, count: async () => Promise.reject(new Error("never called")), hashVisitor: async (visitor: string) => visitor, killed: false, monthKey: "2026-12", verifyBot: async () => true })).ok).toBe(false);
    });

    it("answers the visitor although the count fails", async () => {
        const warn = vi.fn();
        const { result } = await run({ count: async (metric) => countSafely({ warn }, metric, () => Promise.reject(new Error("the root shard is down"))) });

        expect(result.ok).toBe(true);
        // The start, the page it was started from, and the end.
        expect(warn).toHaveBeenCalledTimes(3);
    });
});
