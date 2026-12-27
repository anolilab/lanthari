/**
 * Report share links (Agency plan): a signed, expiring link to one stored run, for a client without an account.
 *
 * The link names organisation, run and expiry and carries an HMAC of them. The public route re-checks the signature, the
 * expiry and that the run still exists, so deleting a run (or its site) ends its links. Nothing else is reachable through it.
 */
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { shareUrl } from "./lib/share-url.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";
import { planLimitError } from "./lib/refusal.js";

/** Share links per caller: signing is cheap, but each link is a public door to a report. */
const shareLimits = { share: { kind: "token bucket", period: 60_000, rate: 20 } } as const;

export const MAX_DAYS = 30;

export const share = action
    .input({ days: v.optional(v.number()), runId: v.id("runs") })
    .use(rateLimit((ctx) => actionRateLimiter(ctx, shareLimits), "share", { key: byCaller }))
    .action(async ({ args, ctx }): Promise<{ expiresAt: number; url: string }> => {
        const { organizationId } = await requireAction(ctx, "runs.share");
        const allowed = await ctx.runQuery(internal.runs.shareAllowed, { organizationId, runId: args.runId });

        if (!allowed) {
            throw planLimitError("share links are part of the Agency plan");
        }

        const days = Math.min(MAX_DAYS, Math.max(1, Math.floor(args.days ?? 14)));
        const link = await shareUrl(ctx, organizationId, String(args.runId), days);

        ctx.log.info("run.shared", { expiresAt: link.expiresAt, organizationId, runId: String(args.runId) });

        return link;
    });
