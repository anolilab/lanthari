/**
 * Domain-proof policy for a site: which check runs next, reserving a check, recording its outcome and keeping a transient lookup
 * failure from ending the weekly re-check chain. The exported procedures in `lunora/sites.ts` are the thin HTTP/RPC bindings.
 */
import { internal } from "#lunora/_generated/internal.js";
import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import { cancelSchedule, scheduleActive } from "../runs.js";
import { recordActivity } from "../saas/index.js";
import { eraseLogin } from "./login-erase.js";
import { ROOT_SHARD } from "./platform-admin.js";
import { rateLimitedError } from "./refusal.js";
import { activeSiteCount, ownSite, planLimits } from "./site-records.js";

const RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_MS = 24 * 60 * 60 * 1000;

export interface VerificationTarget {
    host: string;
    state: "lost" | "pending" | "verified";
    token: string;
}

/** The next websites to look for a proof on: without one, not looked at within the cooldown, the ones looked at longest ago first. */
export const nextOpenProofsOf = async (ctx: QueryCtx, args: { cooldownMs: number; limit: number; organizationId: string }): Promise<Id<"sites">[]> => {
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", args.organizationId))
        .collect();
    const startedAt = (site: Doc<"sites">): number => site.verification.checkStartedAt ?? 0;

    return sites
        .filter((site) => site.verification.state !== "verified" && ctx.now - startedAt(site) >= args.cooldownMs)
        .toSorted((a, b) => startedAt(a) - startedAt(b))
        .slice(0, args.limit)
        .map((site) => site._id);
};

/** The host, proof state and token for a site of the caller's own organisation. */
export const verificationTargetOf = async (ctx: QueryCtx, organizationId: string, siteId: Id<"sites">): Promise<VerificationTarget> => {
    const site = await ownSite(ctx, organizationId, siteId);

    return { host: site.host, state: site.verification.state, token: site.verification.token };
};

/** Reserves the right to check a site's proof now; one per site per cooldown. */
export const reserveCheckFor = async (ctx: MutationCtx, args: { cooldownMs: number; organizationId: string; siteId: Id<"sites"> }): Promise<VerificationTarget> => {
    const site = await ownSite(ctx, args.organizationId, args.siteId);
    const started = site.verification.checkStartedAt;

    if (started !== undefined && ctx.now - started < args.cooldownMs) {
        throw rateLimitedError("this site was checked a moment ago; wait half a minute");
    }

    await ctx.db.patch("sites", args.siteId, { verification: { ...site.verification, checkStartedAt: ctx.now } });

    return { host: site.host, state: site.verification.state, token: site.verification.token };
};

/** Stores one proof check's outcome, starting/pausing the site's check chain as documented on the procedure. */
export const recordVerificationResult = async (ctx: MutationCtx, args: { method?: "dns" | "meta" | "file" | undefined; ok: boolean; organizationId: string; siteId: Id<"sites"> }): Promise<{ state: "lost" | "pending" | "verified" }> => {
    const site = await ownSite(ctx, args.organizationId, args.siteId);
    const before = site.verification;

    if (typeof site.recheckJobId === "string") {
        await ctx.scheduler.cancel(site.recheckJobId);
    }

    const schedule = (delay: number) =>
        ctx.scheduler.runAfter(delay, internal.verification.recheck, { organizationId: args.organizationId, siteId: args.siteId }, { shardKey: args.organizationId });

    if (args.ok) {
        const { limits: planLimit } = await planLimits(ctx, args.organizationId);
        const resume = site.paused && site.pauseReason === "verification" && (await activeSiteCount(ctx, args.organizationId)) < planLimit.sites;
        const jobId = await schedule(RECHECK_MS);

        await ctx.db.patch("sites", args.siteId, {
            recheckJobId: jobId,
            verification: { checkStartedAt: before.checkStartedAt, checkedAt: ctx.now, method: args.method, state: "verified", token: before.token, verifiedAt: before.verifiedAt ?? ctx.now },
            ...(resume ? { pauseReason: null, paused: false } : {}),
            ...(site.paused && site.pauseReason === "verification" && !resume ? { pauseReason: "plan" as const } : {}),
        });

        // The chain starts when the site is verified and active: the first check in its turn (at once for a single site), then by cadence.
        if (resume || (before.state === "lost" && !site.paused)) {
            await scheduleActive(ctx, { ...site, recheckJobId: jobId });
        }

        if (before.state !== "verified") {
            await recordActivity(ctx, {
                action: "site.verified",
                actorId: "system",
                meta: { host: site.host, method: args.method },
                organizationId: args.organizationId,
                subjectId: String(args.siteId),
                subjectType: "site",
            });
            // A second organisation with a trial that verifies this host loses its trial; the root keeps the hosts.
            await ctx.scheduler.runAfter(0, internal.trials.noteHost, { host: site.host, organizationId: args.organizationId }, { shardKey: ROOT_SHARD });
            await ctx.scheduler.runAfter(0, internal.referrals.noteHost, { host: site.host, organizationId: args.organizationId }, { shardKey: ROOT_SHARD });
        }

        return { state: "verified" };
    }

    if (before.state === "verified" && before.failure === undefined) {
        // One miss is not a loss: a deploy or a resolver hiccup. Look again tomorrow.
        const jobId = await schedule(RETRY_MS);

        await ctx.db.patch("sites", args.siteId, { recheckJobId: jobId, verification: { ...before, checkedAt: ctx.now, failure: "not-found" } });
        ctx.log.warn("site.verification_failed", { host: site.host, organizationId: args.organizationId, subjectId: String(args.siteId) });

        return { state: "verified" };
    }

    if (before.state === "verified") {
        await ctx.db.patch("sites", args.siteId, {
            pauseReason: "verification",
            paused: true,
            recheckJobId: null,
            verification: { ...before, checkedAt: ctx.now, failure: "not-found", state: "lost" },
        });
        await cancelSchedule(ctx, site);
        // Without the proof the site is not ours to log in to: the stored login is erased, and the feed says so.
        await eraseLogin(ctx, args.organizationId, args.siteId, "verification-lost");
        await recordActivity(ctx, {
            action: "site.verification_lost",
            actorId: "system",
            meta: { host: site.host },
            organizationId: args.organizationId,
            subjectId: String(args.siteId),
            subjectType: "site",
        });
        ctx.log.error("site.verification_lost", { host: site.host, organizationId: args.organizationId, subjectId: String(args.siteId) });

        return { state: "lost" };
    }

    await ctx.db.patch("sites", args.siteId, { recheckJobId: null, verification: { ...before, checkedAt: ctx.now, failure: "not-found" } });

    return { state: before.state };
};

/** Puts the next weekly re-check back by `delayMs`, replacing the stored job id so a later record cancels it too. */
export const rescheduleRecheckFor = async (ctx: MutationCtx, args: { delayMs: number; organizationId: string; siteId: Id<"sites"> }): Promise<null> => {
    const site = await ownSite(ctx, args.organizationId, args.siteId);

    if (site.verification.state !== "verified") {
        return null;
    }

    if (typeof site.recheckJobId === "string") {
        await ctx.scheduler.cancel(site.recheckJobId);
    }

    const jobId = await ctx.scheduler.runAfter(args.delayMs, internal.verification.recheck, { organizationId: args.organizationId, siteId: args.siteId }, { shardKey: args.organizationId });

    await ctx.db.patch("sites", args.siteId, { recheckJobId: jobId });

    return null;
};
