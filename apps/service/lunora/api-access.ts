/**
 * Whether the organisation's plan includes the HTTP API (`PlanLimits.api`: Pro and Agency, a running trial counting as Pro). Read on the
 * organisation's own shard, from `orgPlan`, so every reader of the plan agrees. Making a key asks it (`lunora/api-keys.ts`), and so
 * does every request a key makes (`lunora/api/routes.ts`): a key of an organisation that dropped below Pro is not deleted, it answers
 * 402 until the plan is back.
 */
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { orgPlan } from "./lib/org-plan.js";
import { rlsInternalQuery, rlsQuery } from "./policies/index.js";

/** Internal: the caller has already named the organisation from a verified claim. */
export const allowed = rlsInternalQuery.input({ organizationId: v.string() }).query(async ({ args: { organizationId }, ctx }): Promise<boolean> => (await orgPlan(ctx, organizationId)).plan.limits.api);

/** For the settings page and for a key's request: whether the caller's organisation has the API. A key reaches it with `sites.read`, the page as any member. */
export const access = rlsQuery.query(async ({ ctx }): Promise<{ allowed: boolean }> => {
    const { organizationId } = await requireAction(ctx, "sites.read");

    return { allowed: (await orgPlan(ctx, organizationId)).plan.limits.api };
});
