/**
 * Site lookup and plan helpers shared by the sites CRUD and site verification modules.
 */
import { LunoraError } from "@lunora/errors";

import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import type { PlanLimits } from "../plans.js";
import { orgPlan } from "./org-plan.js";

export const planLimits = async (ctx: QueryCtx | MutationCtx, organizationId: string): Promise<{ limits: PlanLimits; plan: string; trialEndsAt?: number }> => {
    const { plan, trialEndsAt } = await orgPlan(ctx, organizationId);

    return { limits: plan.limits, plan: plan.id, ...(trialEndsAt === undefined ? {} : { trialEndsAt }) };
};

/** A site of this organisation, or NOT_FOUND. */
export const ownSite = async (ctx: QueryCtx | MutationCtx, organizationId: string, siteId: Id<"sites">): Promise<Doc<"sites">> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return site;
};

export const activeSiteCount = async (ctx: QueryCtx | MutationCtx, organizationId: string): Promise<number> => {
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .collect();

    return sites.filter((site) => !site.paused).length;
};
