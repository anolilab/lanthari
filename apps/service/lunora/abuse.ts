/**
 * Abuse and cost control for the public check (plan 009, Parts 11 and 13).
 *
 * `take` is a fixed-window counter: one atomic increment that is refused once the limit is reached. The anonymous check
 * takes from three counters (the visitor per hour, the visitor per day, and the global monthly browser budget) before it
 * does any work. The kill switch is the `KILL_SWITCH` variable: set it and every new run and anonymous check is refused
 * while stored data stays readable.
 */
import { internal } from "#lunora/_generated/internal.js";
import { v } from "#lunora/_generated/server.js";

import { requireRoot, ROOT_SHARD } from "./lib/platform-admin.js";
import { rlsInternalMutation } from "./policies/index.js";

/** The most expired counters one `sweep` run deletes; a full batch schedules the next run. */
const SWEEP_BATCH = 200;

/**
 * Deletes every counter whose window is over (`expiresAt` passed). A counter's key holds a keyed hash of the visitor's address, not the address (`lib/visitor-hash.ts`: the hourly, daily and reuse keys of the
 * free check, the /24 or /64 range of the organisation cap), and `take` removes only five expired rows per call, so on a quiet night a row
 * could stay for as long as nobody asks again. `lunora/crons.ts` runs this every night: no counter lives longer than its window plus the
 * one after it (at most two days for the daily ones) and the time to the next night. A key carries its window, so an expired row is never
 * read again.
 */
export const sweep = rlsInternalMutation.mutation(async ({ ctx }): Promise<{ deleted: number }> => {
    requireRoot(ctx);

    const expired = await ctx.db
        .query("usage_counters")
        .withIndex("byExpiry", (q) => q.lt("expiresAt", ctx.now))
        .take(SWEEP_BATCH);

    await Promise.all(expired.map((row) => ctx.db.delete("usage_counters", row._id)));

    if (expired.length === SWEEP_BATCH) {
        await ctx.scheduler.runAfter(0, internal.abuse.sweep, {}, { shardKey: ROOT_SHARD });
    }

    return { deleted: expired.length };
});

export const take = rlsInternalMutation
    .input({ key: v.string().max(200), limit: v.number(), windowMs: v.number() })
    .mutation(async ({ args, ctx }): Promise<{ allowed: boolean; remaining: number }> => {
        const window = Math.floor(ctx.now / args.windowMs);
        const key = `${args.key}:${window}`;
        // A few expired counters go on every call, so the table does not need a cron.
        const [row, expired] = await Promise.all([
            ctx.db
                .query("usage_counters")
                .withIndex("byKey", (q) => q.eq("key", key))
                .first(),
            ctx.db
                .query("usage_counters")
                .withIndex("byExpiry", (q) => q.lt("expiresAt", ctx.now))
                .take(5),
        ]);

        await Promise.all(expired.map((old) => ctx.db.delete("usage_counters", old._id)));

        const used = row?.count ?? 0;

        if (used >= args.limit) {
            return { allowed: false, remaining: 0 };
        }

        if (row) {
            await ctx.db.patch("usage_counters", row._id, { count: used + 1 });
        } else {
            await ctx.db.insert("usage_counters", { count: 1, expiresAt: (window + 2) * args.windowMs, key });
        }

        return { allowed: true, remaining: args.limit - used - 1 };
    });
