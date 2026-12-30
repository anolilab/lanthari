/**
 * Daily counters of product events (plan 045, step 2): how many free checks, sign-ups, organisations, trials, checks and plan changes
 * there were on a day, kept in our own store, with no third party and no personal data.
 *
 * A row is a metric name, a UTC calendar day and a number (`lib/metrics.ts`). Nothing in it says whose event it was. The places that
 * know an event happened call `countEvent` (`lib/count-event.ts`) at the point where the action is already claimed or deduplicated,
 * and that hands the count to `increment` on the root shard. Every function here runs on the root shard: an unsharded table exists
 * in every shard, and a count written on a tenant's shard would be lost.
 *
 * The counters are kept `METRIC_RETENTION_DAYS` days; `prune` deletes the older ones every night (`lunora/crons.ts`).
 */
import { LunoraError } from "@lunora/errors";
import { recordToolCall } from "@lunora/mcp/worker";

import { internal } from "#lunora/_generated/internal.js";
import type { MutationCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import type { Metric } from "./lib/metrics.js";
import { isDay, isMetric, METRIC_RETENTION_DAYS, metricOfToolCall, METRICS, metricValidator, oldestKeptDay, utcDay } from "./lib/metrics.js";
import { requirePlatformAdmin, requireRoot, ROOT_SHARD } from "./lib/platform-admin.js";
import { rlsInternalMutation, rlsQuery } from "./policies/index.js";

/** The most counters one `prune` run deletes; a full batch schedules the next run. */
const PRUNE_BATCH = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The latest and earliest moment a `Date` holds, in milliseconds. */
const MAX_TIME = 8.64e15;
/** The longest span `daily` answers, in days, and so the most rows: one per metric and day. */
const READ_MAX_DAYS = METRIC_RETENTION_DAYS + 1;
const READ_MAX_ROWS = READ_MAX_DAYS * METRICS.length;

export interface DailyCount {
    count: number;
    day: string;
    metric: Metric;
}

const addOne = async (ctx: Pick<MutationCtx, "db">, metric: Metric, at: number): Promise<void> => {
    const day = utcDay(at);
    const row = await ctx.db
        .query("daily_counters")
        .withIndex("byDayMetric", (q) => q.eq("day", day).eq("metric", metric))
        .first();

    if (row) {
        await ctx.db.patch("daily_counters", row._id, { count: row.count + 1 });
    } else {
        await ctx.db.insert("daily_counters", { count: 1, day, metric });
    }
};

/**
 * Adds one to the counter of `metric` on the UTC day of `at`. Not idempotent by itself: the caller counts where the action is claimed,
 * so one action is counted once (a redelivered claim returns before it gets here).
 */
export const increment = rlsInternalMutation.input({ at: v.number(), metric: metricValidator }).mutation(async ({ args: { at, metric }, ctx }): Promise<null> => {
    requireRoot(ctx);

    // The validator already limits the name; the guard keeps a value that came another way out of the table.
    if (!isMetric(metric) || !Number.isFinite(at) || Math.abs(at) > MAX_TIME) {
        throw new LunoraError("VALIDATION_ERROR", "not a metric or not a time");
    }

    await addOne(ctx, metric, at);

    return null;
});

/**
 * Counts one finished tool call of an assistant (`lunora/mcp/route.ts`): in the shard's metric history, where Studio reads the time and the
 * errors of the last 24 hours, and in the daily counters. It is told the tool, the outcome and the duration, never who called.
 */
export const toolCalled = rlsInternalMutation.input({ durationMs: v.number(), ok: v.boolean(), tool: v.string().max(64) }).mutation(async ({ args: call, ctx }): Promise<null> => {
    requireRoot(ctx);
    recordToolCall(ctx.metrics, call);
    await addOne(ctx, metricOfToolCall(call), ctx.now);

    return null;
});

/**
 * Deletes the counters of the days before `oldestKeptDay`: nothing older than `METRIC_RETENTION_DAYS` days stays. Run every night by
 * `lunora/crons.ts`; a batch that was full schedules the next run.
 */
export const prune = rlsInternalMutation.mutation(async ({ ctx }): Promise<{ deleted: number }> => {
    requireRoot(ctx);

    const old = await ctx.db
        .query("daily_counters")
        .withIndex("byDayMetric", (q) => q.lt("day", oldestKeptDay(ctx.now)))
        .take(PRUNE_BATCH);

    await Promise.all(old.map((row) => ctx.db.delete("daily_counters", row._id)));

    if (old.length === PRUNE_BATCH) {
        await ctx.scheduler.runAfter(0, internal.metrics.prune, {}, { shardKey: ROOT_SHARD });
    }

    return { deleted: old.length };
});

/**
 * The counters of the days from `from` to `to`, both included (`YYYY-MM-DD`, UTC), one row per day and metric that was counted, oldest
 * first. A day with no row had no event. Platform admin only; at most 401 days.
 */
export const daily = rlsQuery.input({ from: v.string().max(10), to: v.string().max(10) }).query(async ({ args: { from, to }, ctx }): Promise<DailyCount[]> => {
    await requirePlatformAdmin(ctx);

    if (!isDay(from) || !isDay(to) || from > to) {
        throw new LunoraError("VALIDATION_ERROR", "from and to are days as YYYY-MM-DD, from not after to");
    }

    if ((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS >= READ_MAX_DAYS) {
        throw new LunoraError("VALIDATION_ERROR", `at most ${String(READ_MAX_DAYS)} days at a time`);
    }

    const rows = await ctx.db
        .query("daily_counters")
        .withIndex("byDayMetric", (q) => q.gte("day", from).lte("day", to))
        .take(READ_MAX_ROWS);

    return rows.map((row) => ({ count: row.count, day: row.day, metric: row.metric }));
});
