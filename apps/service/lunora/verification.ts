/**
 * Domain verification (plan 009, Part 5): the action a person starts, and the weekly re-check the scheduler runs.
 * The checks themselves are `lib/verify.ts`; the outcome is stored by `sites.recordVerification`.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import { action, internalAction, v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { errorCodeOf, errorField } from "./lib/failure.js";
import type { VerificationTarget } from "./lib/site-verification.js";
import { checkVerification, type VerifyMethod } from "./lib/verify.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";

/** Proof checks per caller, across sites; each site also has its own cooldown (`sites.reserveCheck`). */
const checkLimits = { verify: { kind: "token bucket", period: 60_000, rate: 10 } } as const;

/** `checkOpen` looks at `OPEN_BATCH` websites a time, so ten a minute per caller as well: nobody has proven yet that these websites are theirs. */
const openLimits = { verifyOpen: { kind: "token bucket", period: 60_000, rate: 2 } } as const;
const OPEN_BATCH = 5;

const COOLDOWN_MS = 30_000;
const RECHECK_AFTER_LOOKUP_FAILURE_MS = 24 * 60 * 60 * 1000;

const methodFailureLogger =
    (log: { error: (event: string, fields: Record<string, unknown>) => void }, organizationId: string, siteId: string) =>
    (method: VerifyMethod, error: unknown): void => {
        log.error("verification.method_failed", { error: errorCodeOf(error), method, organizationId, siteId });
    };

export const check = action
    .input({ siteId: v.id("sites") })
    .use(rateLimit((ctx) => actionRateLimiter(ctx, checkLimits), "verify", { key: byCaller }))
    .action(async ({ args: { siteId }, ctx }): Promise<{ failure?: string; state: "lost" | "pending" | "verified" }> => {
        const { organizationId } = await requireAction(ctx, "verification.check");
        // Each check makes outbound requests to a third party's site: the reservation is atomic and per site.
        const target = await ctx.runMutation(internal.sites.reserveCheck, { cooldownMs: COOLDOWN_MS, organizationId, siteId });

        const result = await checkVerification(ctx.fetch, target.host, target.token, methodFailureLogger(ctx.log, organizationId, String(siteId)));
        const stored = await ctx.runMutation(internal.sites.recordVerification, {
            ok: result.ok,
            organizationId,
            siteId,
            ...(result.ok ? { method: result.method } : {}),
        });

        if (result.ok) {
            ctx.log.info("site.verification_checked", { ok: true, organizationId, siteId: String(siteId), state: stored.state });
        } else {
            ctx.log.warn("site.verification_failed", { failure: result.failure, organizationId, siteId: String(siteId), state: stored.state });
        }

        return result.ok ? { state: stored.state } : { failure: result.failure, state: stored.state };
    });

/** Looks for the proof on the next few websites of the organisation that have none. The page calls it again until none is left. */
export const checkOpen = action.use(rateLimit((ctx) => actionRateLimiter(ctx, openLimits), "verifyOpen", { key: byCaller })).action(async ({ ctx }): Promise<{ looked: number; proven: number }> => {
    const { organizationId } = await requireAction(ctx, "verification.check");
    const siteIds = await ctx.runQuery(internal.sites.nextOpenProofs, { cooldownMs: COOLDOWN_MS, limit: OPEN_BATCH, organizationId });
    const results = await Promise.all(
        siteIds.map(async (siteId) => {
            // Reserved per website like a single look: one that another person looks at right now, or that was removed meanwhile, is left out.
            const target = await ctx.runMutation(internal.sites.reserveCheck, { cooldownMs: COOLDOWN_MS, organizationId, siteId }).catch((error: unknown) => {
                const code = errorField(error, "code");

                if (code === "NOT_FOUND" || code === "RATE_LIMITED") {
                    return undefined;
                }

                throw error;
            });

            return target === undefined
                ? undefined
                : {
                      result: await checkVerification(ctx.fetch, target.host, target.token, methodFailureLogger(ctx.log, organizationId, String(siteId))),
                      siteId,
                  };
        }),
    );
    let looked = 0;
    let proven = 0;

    // Stored one after another: each website proven here takes its turn for the first check behind the one before it (`scheduleActive`).
    for (const entry of results) {
        if (entry !== undefined) {
            const { result, siteId } = entry;
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- in order on purpose, see above
            const { state } = await ctx.runMutation(internal.sites.recordVerification, { ok: result.ok, organizationId, siteId, ...(result.ok ? { method: result.method } : {}) });

            looked += 1;
            proven += state === "verified" ? 1 : 0;
        }
    }

    ctx.log.info("site.open_proofs_checked", { looked, organizationId, proven });

    return { looked, proven };
});

/** Fired by the scheduler a week after a proof, on the organisation's shard, with no end user behind it. */
export const recheck = internalAction.input({ organizationId: v.string(), siteId: v.id("sites") }).action(async ({ args: { organizationId, siteId }, ctx }): Promise<null> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    let target: VerificationTarget | undefined;

    try {
        target = await ctx.runQuery(internal.sites.verificationTarget, { organizationId, siteId });
    } catch (error) {
        // Only a removed site is nothing to keep up; anything else is a failure of the recheck chain and must be visible (and retried by the runtime).
        if (error instanceof LunoraError && error.code === "NOT_FOUND") {
            return null;
        }

        ctx.log.error("verification.recheck_lookup_failed", { error: errorCodeOf(error), organizationId, siteId: String(siteId) });
        // Keep the weekly chain alive: a transient lookup miss must not leave a verified site unchecked forever.
        await ctx.runMutation(internal.sites.rescheduleRecheck, { delayMs: RECHECK_AFTER_LOOKUP_FAILURE_MS, organizationId, siteId });

        return null;
    }

    // The site was removed since this job was scheduled, or it is not verified any more: nothing to keep up.
    if (target === undefined || target.state !== "verified") {
        return null;
    }

    const result = await checkVerification(ctx.fetch, target.host, target.token, methodFailureLogger(ctx.log, organizationId, String(siteId)));

    const stored = await ctx.runMutation(internal.sites.recordVerification, { ok: result.ok, organizationId, siteId, ...(result.ok ? { method: result.method } : {}) });

    if (!result.ok) {
        ctx.log.warn("verification.recheck_failed", { organizationId, siteId: String(siteId), state: stored.state });
    }

    return null;
});
