/**
 * The plan an organisation is held to, read on its own shard: what it pays for (`org_settings.plan`) and, while that is
 * Free, Pro for as long as its trial runs. Every reader of the plan goes through here, so none can disagree about a trial,
 * and a trial whose end job never ran is over all the same.
 */
import type { MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import { planById } from "../plans.js";
import { effectivePlanId, trialGrantEndsAt } from "./trial.js";

export const orgPlan = async (ctx: MutationCtx | QueryCtx, organizationId: string) => {
    const row = await ctx.db
        .query("org_settings")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    return {
        plan: planById(effectivePlanId(row?.plan, row?.trialEndsAt, ctx.now)),
        row,
        /** Set only while the trial is what gives the plan. */
        trialEndsAt: trialGrantEndsAt(row?.plan, row?.trialEndsAt, ctx.now),
    };
};
