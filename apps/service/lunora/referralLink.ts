/**
 * Asking for a referral link, on the organisation's own shard (plan 023, step 2). Only an organisation with a verified site gets
 * one. The shard knows its sites; the code lives on the root shard, so this hands the verified hosts there through the
 * scheduler, which also covers an organisation that verified a site before referrals existed.
 * No link while the programme is off (`REFERRALS_ENABLED`), and no new one while the paid plans are not on sale: a commission needs a paid period. A link that exists keeps working.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";

import { requireAction } from "./authz.js";
import { readPaidPlansOnSale } from "./lib/paid-plans.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { ROOT_SHARD } from "./lib/platform-admin.js";
import { rlsMutation } from "./policies/index.js";
import { requireReferralsEnabled } from "./lib/referrals-flag.js";

const limits = { write: { kind: "token bucket", period: 60_000, rate: 10 } } as const;

const limiter = dbLimiter(limits);

export const request = rlsMutation.use(rateLimit(limiter, "write", { key: byCaller })).mutation(async ({ ctx }): Promise<{ requested: true }> => {
    const { organizationId } = await requireAction(ctx, "referrals.read");

    await requireReferralsEnabled(ctx);

    if (!(await readPaidPlansOnSale(ctx))) {
        throw new LunoraError("UNPROCESSABLE", "the referral programme starts with the paid plans");
    }

    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .collect();
    const hosts = sites.filter((site) => site.verification.state === "verified").map((site) => site.host);

    if (hosts.length === 0) {
        throw new LunoraError("UNPROCESSABLE", "verify a site first: a referral link needs one");
    }

    await ctx.scheduler.runAfter(0, internal.referrals.register, { hosts, organizationId }, { shardKey: ROOT_SHARD });
    ctx.log.info("referral.link_requested", { organizationId });

    return { requested: true };
});
