/**
 * Which billing incidents the owners were already mailed about (plan 009, Part 10). One row per incident key
 * (`lib/past-due-notice.ts`); the unique index makes the claim atomic, so a redelivered webhook cannot mail twice.
 */
import { v } from "#lunora/_generated/server.js";

import { rlsInternalMutation } from "./policies/index.js";

/** Takes the right to mail one incident; `false` when it was taken before. */
export const claim = rlsInternalMutation.input({ key: v.string().max(300) }).mutation(async ({ args: { key }, ctx }): Promise<boolean> => {
    const existing = await ctx.db
        .query("billing_notices")
        .withIndex("byKey", (q) => q.eq("key", key))
        .first();

    if (existing) {
        return false;
    }

    await ctx.db.insert("billing_notices", { createdAt: ctx.now, key });
    ctx.log.info("billing.past_due_notice_claimed", { key });

    return true;
});

/** Gives the claim back after a send that failed before any mail went out, so the next delivery can try again. */
export const release = rlsInternalMutation.input({ key: v.string().max(300) }).mutation(async ({ args: { key }, ctx }): Promise<null> => {
    const existing = await ctx.db
        .query("billing_notices")
        .withIndex("byKey", (q) => q.eq("key", key))
        .first();

    if (existing) {
        await ctx.db.delete("billing_notices", existing._id);
        ctx.log.info("billing.past_due_notice_released", { key });
    }

    return null;
});
