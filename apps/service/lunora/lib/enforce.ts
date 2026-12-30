/**
 * Holds an organisation's sites to the plan it is on now (a downgrade, or a trial that ended). Sites over the plan's limit
 * are paused, newest first, and never deleted; the owner picks which stay (plan 009, Part 10).
 *
 * `org_settings.enforcedPlan` says which plan the sites were last held to. A read that finds the plan it derives now to be
 * another one enforces again, so a trial whose end job never ran still ends the sites it no longer covers. Enforcing twice
 * for one plan changes nothing.
 */
import { internal } from "#lunora/_generated/internal.js";
import type { Doc, MutationCtx } from "#lunora/_generated/server.js";

import { recordActivity } from "../saas/index.js";
import type { Cadence } from "../plans.js";
import { cadenceAllowed, MAX_SITES, planById } from "../plans.js";
import { holdsAfterChange } from "./billing.js";
import { isDowngrade } from "./downgrade-notice.js";
import { eraseLogin } from "./login-erase.js";
import { ROOT_SHARD } from "./platform-admin.js";
import { effectivePlanId } from "./trial.js";

type CancelSchedule = (ctx: MutationCtx, site: Doc<"sites">) => Promise<void>;

/** Pauses the sites over `planId`'s count, lowers a cadence it does not allow and erases the logins a plan without logins cannot hold. Returns how many sites it paused and how many logins it erased. */
const enforceLimits = async (ctx: MutationCtx, organizationId: string, planId: string, cancel: CancelSchedule): Promise<{ loginsErased: number; paused: number }> => {
    const planLimit = planById(planId).limits;
    // `create` refuses a site past the plan's count, paused ones included, so no organisation ever holds more than
    // the largest plan allows; a downgrade pauses sites but never adds any.
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .take(MAX_SITES);
    const active = sites.filter((site) => !site.paused).sort((a, b) => a.createdAt - b.createdAt);
    const toPause = active.slice(planLimit.sites);

    // Two passes, because a site can be in both and its two patches must not run at once.
    await Promise.all(
        toPause.map(async (site) => {
            await ctx.db.patch("sites", site._id, { pauseReason: "plan", paused: true });
            await cancel(ctx, site);
        }),
    );
    await Promise.all(
        sites
            .filter((site) => !cadenceAllowed(planLimit, site.cadence))
            .map((site) => ctx.db.patch("sites", site._id, { cadence: planLimit.cadence as Cadence })),
    );

    // A plan without logins holds no test account's password: it is erased when the plan is, and the feed says why.
    const erased = planLimit.siteLogin ? [] : await Promise.all(sites.map((site) => eraseLogin(ctx, organizationId, site._id, "downgrade")));

    return { loginsErased: erased.filter(Boolean).length, paused: toPause.length };
};

/**
 * The plan the sites were held to until `now`, trial included: a subscription ending during a trial changes nothing yet. A row
 * from before the `enforcedPlan` marker existed was last held to the plan it derives; no row at all means Free.
 */
export const planBefore = (row: Pick<Doc<"org_settings">, "enforcedPlan" | "plan" | "trialEndsAt"> | null, now: number): string =>
    row === null ? "free" : (row.enforcedPlan ?? effectivePlanId(row.plan, row.trialEndsAt, now));

/**
 * Enforces the plan the organisation is held to at `ctx.now` and records that. `prior` is the `org_settings` row as it was
 * before the caller patched it (`null` when there was none): the activity entry says the plan came from `planBefore(prior)`.
 * Left out, the row as it is now stands in. Does nothing when there is no `org_settings` row: an organisation that never had a
 * plan pushed has no sites over any limit.
 */
export const enforceEffective = async (ctx: MutationCtx, organizationId: string, cancel: CancelSchedule, prior?: Doc<"org_settings"> | null): Promise<{ paused: number }> => {
    const row = await ctx.db
        .query("org_settings")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    if (!row) {
        return { paused: 0 };
    }

    const now = effectivePlanId(row.plan, row.trialEndsAt, ctx.now);
    const from = planBefore(prior === undefined ? row : prior, ctx.now);

    if (from !== now) {
        await recordActivity(ctx, { action: "plan.changed", actorId: "system", meta: { from, to: now }, organizationId, subjectType: "billing" });
    }

    const { loginsErased, paused } = await enforceLimits(ctx, organizationId, now, cancel);
    // A plan with a shorter history starts a grace for the runs it no longer keeps; the same plan enforced again changes nothing.
    const holds = from === now ? undefined : holdsAfterChange(row.historyHolds, planById(from).limits.historyDays, planById(now).limits.historyDays, ctx.now);

    if (row.enforcedPlan !== now || holds !== undefined) {
        await ctx.db.patch("org_settings", row._id, { enforcedPlan: now, ...(holds === undefined ? {} : { historyHolds: holds }) });
    }

    // The owners hear of a smaller plan once, in the transaction that applied it: `enforcedPlan` has moved, so the same change is not seen again.
    if (from !== now && isDowngrade(from, now)) {
        await ctx.scheduler.runAfter(0, internal.downgrade_notice.notify, { changedAt: ctx.now, from, loginsErased, organizationId, paused, to: now }, { shardKey: ROOT_SHARD });
    }

    return { paused };
};

/** Enforces when the plan derived now is not the one the sites were last held to (a trial ended without its job). */
export const ensureEnforced = async (ctx: MutationCtx, organizationId: string, cancel: CancelSchedule): Promise<void> => {
    const row = await ctx.db
        .query("org_settings")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    if (row && row.enforcedPlan !== effectivePlanId(row.plan, row.trialEndsAt, ctx.now)) {
        await enforceEffective(ctx, organizationId, cancel);
    }
};
