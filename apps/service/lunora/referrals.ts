/**
 * Referral links and the payout list (plan 023, step 2).
 *
 * An organisation with a verified site gets a code. A new organisation created from a link with that code is recorded as
 * referred, once. For each paid period of a referred organisation, within 12 months of its first one, the referrer earns 20 %
 * of the plan's net catalog price, written to a ledger when the payment webhook says the period was paid; a refund or a
 * chargeback takes the commission of its period back, whatever the state of the referral. Payouts are made by hand: the admin
 * sees what is open per referrer, and marks a payout paid. No money moves in the app.
 *
 * A referral whose creator or payer shares an address with a member of the referrer is a suspect (self-referral): its commission
 * is held off the payable list until the platform admin clears it or blocks it.
 *
 * Every function here runs on the root shard. The organisation of a member's call comes from the verified claim, never from
 * an argument.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx, Doc, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireRootAction } from "./authz.js";
import { toCsv } from "./lib/csv.js";
import { memberEmails } from "./lib/org-emails.js";
import { requirePlatformAdmin, requireRoot } from "./lib/platform-admin.js";
import { readReferralsEnabled, requireReferralsEnabled } from "./lib/referrals-flag.js";
import {
    commissionOf,
    earnsAt,
    isCode,
    isMonth,
    isPayable,
    legacyPeriodStart,
    MIN_PAYOUT_MINOR,
    monthOf,
    newCode,
    normalizeEmail,
    normalizeIban,
    openMinor,
    refundShareOf,
    samePeriod,
} from "./lib/referral.js";
import { isSecretBoxAvailable, open, seal, SECRET_BOX_UNAVAILABLE, SECRET_UNREADABLE, sealedState } from "./lib/secret-box.js";
import { ruleHost } from "./lib/site-address.js";
import { PLANS } from "./plans.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";
import { actionRateLimiter, byCaller, dbLimiter } from "./ratelimit/index.js";

const DETAILS_KIND = "payout-details";
/** Rows one admin list or one export reads. A programme this large needs a paged list. */
const ADMIN_MAX = 500;
/** Referrers one screening call reads, and the referrals of one referrer it compares. */
const SCREEN_MAX = 100;
const SCREEN_REFERRALS_MAX = 200;
/** What an admin sees, and the export carries, where payout details are stored but no key opens them. */
export const DETAILS_UNREADABLE = "Angaben nicht lesbar";
const LEDGER_MAX = 2000;
const MAX_REFERENCE = 120;
const CURRENCY = "EUR";

const limits = { write: { kind: "token bucket", period: 60_000, rate: 20 } } as const;

const actionLimits = { details: { kind: "token bucket", period: 60_000, rate: 10 } } as const;
const actionLimit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, actionLimits), "details", { key: byCaller });

const limiter = dbLimiter(limits);

const codeOf = async (ctx: Pick<QueryCtx, "db">, organizationId: string): Promise<Doc<"referral_codes"> | null> =>
    ctx.db
        .query("referral_codes")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

const referralOf = async (ctx: Pick<QueryCtx, "db">, organizationId: string): Promise<Doc<"referrals"> | null> =>
    ctx.db
        .query("referrals")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

/** Tells the referrer's feed (owners and admins only) what happened, without naming the referred organisation. */
const feed = async (ctx: MutationCtx, referrerId: string, action: "referral.commission" | "referral.paid" | "referral.signup", amountMinor?: number): Promise<void> => {
    // A deleted organisation's shard is erased: a row written there would stay. The entries link to a page that is not offered while the programme is off.
    if ((await codeOf(ctx, referrerId))?.deletedAt !== undefined || !(await readReferralsEnabled(ctx))) {
        return;
    }

    await ctx.scheduler.runAfter(0, internal.activity.recordSystem, { action, ...(amountMinor === undefined ? {} : { amountMinor }), organizationId: referrerId }, { shardKey: referrerId });
};

type ReversalCause = "chargeback" | "host" | "refund" | "suspect";

/** What of a paid period's commission no refund or exclusion has taken back yet. */
const remaining = (row: Doc<"referral_commissions">): number => row.amountMinor - (row.reversedMinor ?? 0);

/**
 * Takes back what is left of one paid period's commission, or `amount` of it when that is less: a negative row (`refundOf` names the
 * period, `eventKey` is the one place the reversal is made once) and the running total of the referrer. Nothing when nothing is left,
 * so the sum of the reversals of a period never passes its commission. Returns the amount taken back.
 */
const reverseRow = async (ctx: MutationCtx, period: Doc<"referral_commissions">, eventKey: string, at: number, cause: ReversalCause, amount?: number): Promise<number> => {
    const back = Math.min(remaining(period), amount ?? remaining(period));
    const referrer = await codeOf(ctx, period.referrerId);

    if (back <= 0 || !referrer) {
        return 0;
    }

    await ctx.db.insert("referral_commissions", {
        amountMinor: -back,
        at,
        cause,
        createdAt: ctx.now,
        currency: CURRENCY,
        eventKey,
        kind: "refund",
        month: monthOf(at),
        referredId: period.referredId,
        referrerId: period.referrerId,
        refundOf: String(period._id),
        subscriptionId: period.subscriptionId,
    });
    await ctx.db.patch("referral_commissions", period._id, { reversedMinor: (period.reversedMinor ?? 0) + back });
    await ctx.db.patch("referral_codes", referrer._id, { earnedMinor: referrer.earnedMinor - back });

    return back;
};

/** The paid periods of a referred organisation, newest first. */
const periodsOf = async (ctx: Pick<QueryCtx, "db">, referredId: string): Promise<Doc<"referral_commissions">[]> =>
    (
        await ctx.db
            .query("referral_commissions")
            .withIndex("byReferred", (q) => q.eq("referredId", referredId))
            .order("desc")
            .take(LEDGER_MAX)
    ).filter((row) => row.kind === "paid");

/**
 * A referral stops counting after commission was booked for it: every period of it that still holds commission is taken back,
 * paid out or not. What was already paid out cannot be taken back here, so the referrer's open amount goes below zero and the
 * difference carries over against what it earns next.
 */
const exclude = async (ctx: MutationCtx, referral: Doc<"referrals">, reason: "host" | "suspect"): Promise<void> => {
    await ctx.db.patch("referrals", referral._id, { excludedReason: reason });

    let total = 0;

    for (const period of await periodsOf(ctx, referral.organizationId)) {
        // eslint-disable-next-line no-await-in-loop -- each reversal reads the running total the last one wrote
        total += await reverseRow(ctx, period, `reverse:${reason}:${String(period._id)}`, ctx.now, reason);
    }

    if (total > 0) {
        await feed(ctx, referral.referrerId, "referral.commission", -total);
        ctx.log.info("referral.reversed", { amountMinor: -total, reason, referrerId: referral.referrerId });
    }
};

/** A host both sides of a referral verified: the referral does not count, and what it earned is taken back. */
const applyHostRule = async (ctx: MutationCtx, organizationId: string, host: string): Promise<void> => {
    const holders = await ctx.db
        .query("org_hosts")
        .withIndex("byHost", (q) => q.eq("host", host))
        .take(50);

    for (const holder of holders) {
        if (holder.organizationId === organizationId) {
            continue;
        }

        for (const [referred, referrer] of [
            [organizationId, holder.organizationId],
            [holder.organizationId, organizationId],
        ] as const) {
            // eslint-disable-next-line no-await-in-loop -- two reads per holder, and a host has few
            const referral = await referralOf(ctx, referred);

            if (referral && referral.referrerId === referrer && referral.excludedReason === undefined) {
                // eslint-disable-next-line no-await-in-loop -- see above
                await exclude(ctx, referral, "host");
            }
        }
    }
};

/** Remembers a verified host under its rule key (`www.` folded) and applies the host rule to it. */
const addHost = async (ctx: MutationCtx, organizationId: string, address: string): Promise<void> => {
    const host = ruleHost(address);
    const known = await ctx.db
        .query("org_hosts")
        .withIndex("byHost", (q) => q.eq("host", host).eq("organizationId", organizationId))
        .first();

    if (!known) {
        await ctx.db.insert("org_hosts", { createdAt: ctx.now, host, organizationId });
    }

    await applyHostRule(ctx, organizationId, host);
};

/**
 * A verified site was reported for the first time (`sites.recordVerification`): remembers the host, and sets a referral aside
 * when the other side of it verified the same one. Root shard only.
 */
export const noteHost = rlsInternalMutation.input({ host: v.string().max(255), organizationId: v.string() }).mutation(async ({ args: { host, organizationId }, ctx }): Promise<null> => {
    requireRoot(ctx);

    // A programme that is off keeps no new address, except of an organisation that already takes part in a referral: the self-referral rule compares
    // both sides, so one verified while the switch is off would otherwise never be compared. `register` hands the others over when an organisation asks for its link.
    if ((await readReferralsEnabled(ctx)) || (await referralOf(ctx, organizationId)) || (await codeOf(ctx, organizationId))) {
        await addHost(ctx, organizationId, host);
    }

    return null;
});

/**
 * An organisation asks for its link (`referralLink.request`), sending the hosts its shard has verified, so an organisation
 * that verified a site before referrals existed counts too. Gives it a code when it has none. Root shard only.
 */
export const register = rlsInternalMutation
    .input({ hosts: v.array(v.string().max(255)), organizationId: v.string() })
    .mutation(async ({ args: { hosts, organizationId }, ctx }): Promise<{ code?: string }> => {
        requireRoot(ctx);

        if (hosts.length === 0) {
            return {};
        }

        for (const host of hosts.slice(0, 50)) {
            // eslint-disable-next-line no-await-in-loop -- each host's rule reads what the previous one wrote
            await addHost(ctx, organizationId, host);
        }

        const existing = await codeOf(ctx, organizationId);

        if (existing) {
            return existing.deletedAt === undefined ? { code: existing.code } : {};
        }

        // 60 bits of randomness: a clash is not expected, and the unique index would refuse it; three tries cost nothing.
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const code = newCode();
            // eslint-disable-next-line no-await-in-loop -- one try after another, each needs the last one's answer
            const taken = await ctx.db
                .query("referral_codes")
                .withIndex("byCode", (q) => q.eq("code", code))
                .first();

            if (!taken) {
                // eslint-disable-next-line no-await-in-loop -- see above
                await ctx.db.insert("referral_codes", { code, createdAt: ctx.now, earnedMinor: 0, organizationId, paidMinor: 0 });

                return { code };
            }
        }

        throw new LunoraError("INTERNAL", "no free referral code");
    });

/** The organisation a code belongs to, or null when no usable code: unknown or blocked. For the sign-up hook's self check. */
export const referrerOf = rlsInternalQuery.input({ code: v.string().max(64) }).query(async ({ args: { code }, ctx }): Promise<string | null> => {
    requireRoot(ctx);

    if (!isCode(code)) {
        return null;
    }

    const row = await ctx.db
        .query("referral_codes")
        .withIndex("byCode", (q) => q.eq("code", code))
        .first();

    return row && row.blocked !== true && row.deletedAt === undefined ? row.organizationId : null;
});

/**
 * Records that a new organisation was created from a referral link: once, never changed afterwards (only the admin can).
 * An unknown, blocked or own code records nothing. Never fails the creation it follows.
 */
export const attribute = rlsInternalMutation
    .input({ code: v.string().max(64), creatorEmail: v.optional(v.string().max(320)), organizationId: v.string() })
    .mutation(async ({ args: { code, creatorEmail, organizationId }, ctx }): Promise<{ attributed: boolean }> => {
        requireRoot(ctx);

        if (!isCode(code) || !(await readReferralsEnabled(ctx)) || (await referralOf(ctx, organizationId))) {
            return { attributed: false };
        }

        const row = await ctx.db
            .query("referral_codes")
            .withIndex("byCode", (q) => q.eq("code", code))
            .first();

        if (!row || row.blocked === true || row.deletedAt !== undefined || row.organizationId === organizationId) {
            return { attributed: false };
        }

        const email = normalizeEmail(creatorEmail);

        await ctx.db.insert("referrals", {
            code,
            createdAt: ctx.now,
            organizationId,
            referrerId: row.organizationId,
            ...(email === undefined ? {} : { creatorEmail: email }),
        });
        await feed(ctx, row.organizationId, "referral.signup");
        ctx.log.info("referral.signup", { referrerId: row.organizationId });

        return { attributed: true };
    });

const planByPrice = (priceId: string | undefined) => (priceId === undefined ? undefined : PLANS.find((plan) => plan.priceId === priceId));

/** What the ledger did with a payment event; the webhook logs it. */
export type PaymentOutcome = "already-reversed" | "booked" | "duplicate" | "no-organization" | "no-plan" | "not-earned" | "not-referred" | "outside-window" | "programme-off" | "same-period" | "set-aside" | "unknown" | "unmatched";

/**
 * `referredId`, `referrerId` and `screen` come back for any event of a referred organisation, a redelivery included: `screen` says
 * the referral was not yet compared with the referrer's members, which the webhook does next (`screen`).
 */
export interface PaymentResult {
    outcome: PaymentOutcome;
    referredId?: string;
    referrerId?: string;
    screen?: boolean;
}

const periodFacts = (row: Doc<"referral_commissions">) => ({
    at: row.at,
    orderId: row.orderId,
    periodStart: row.periodStart ?? legacyPeriodStart(row.periodKey),
    transactionId: row.transactionId,
});

/**
 * Books a verified payment event: the commission of a paid period, or the reversal of a refunded or charged-back one. One row per
 * provider event (`provider:event id`), so a redelivered event writes nothing, and one row per paid period (events less than a day
 * apart that name no other period, or the same transaction, are one period). A payment for an organisation that names no referral,
 * no known plan, a referral set aside or a period outside the 12 months, and any payment while the programme is off (`REFERRALS_ENABLED`), earns
 * nothing and is written as a row of 0; a refund or chargeback is always applied, switch or not,
 * to the period it names (its transaction id, or an order id only one period carries) or else to the newest one that still holds commission, and when that
 * period is already taken back it is only noted as `unmatched` for the admin. Root shard only.
 */
export const recordPayment = rlsInternalMutation
    .input({
        at: v.number(),
        eventId: v.string().max(255),
        kind: v.union(v.literal("paid"), v.literal("refund"), v.literal("chargeback")),
        orderId: v.optional(v.string().max(255)),
        paidMinor: v.optional(v.number()),
        periodStart: v.optional(v.number()),
        priceId: v.optional(v.string().max(255)),
        provider: v.string().max(40),
        referenceId: v.optional(v.string().max(255)),
        refundMinor: v.optional(v.number()),
        subscriptionId: v.optional(v.string().max(255)),
        transactionId: v.optional(v.string().max(255)),
    })
    .mutation(async ({ args, ctx }): Promise<PaymentResult> => {
        requireRoot(ctx);

        const eventKey = `${args.provider}:${args.eventId}`;
        const seen = await ctx.db
            .query("referral_commissions")
            .withIndex("byEventKey", (q) => q.eq("eventKey", eventKey))
            .first();

        if (seen) {
            const earlier = await referralOf(ctx, seen.referredId);

            return {
                outcome: "duplicate",
                referredId: seen.referredId,
                referrerId: seen.referrerId,
                screen: earlier !== null && earlier.review === undefined && earlier.excludedReason === undefined,
            };
        }

        // The organisation: what the event says, else the stored subscription it names.
        const subscription =
            args.subscriptionId === undefined
                ? null
                : await ctx.db
                      .query("payment_subscriptions")
                      .withIndex("by_provider_subscription", (q) => q.eq("provider", args.provider).eq("providerSubscriptionId", args.subscriptionId as string))
                      .first();
        const referredId = args.referenceId ?? subscription?.referenceId;

        if (referredId === undefined) {
            return { outcome: "no-organization" };
        }

        const referral = await referralOf(ctx, referredId);
        const referrer = referral ? await codeOf(ctx, referral.referrerId) : null;

        if (!referral || !referrer) {
            return { outcome: "not-referred" };
        }

        const result = (outcome: PaymentOutcome): PaymentResult => ({
            outcome,
            referredId,
            referrerId: referral.referrerId,
            screen: referral.review === undefined && referral.excludedReason === undefined,
        });
        const base = {
            at: args.at,
            createdAt: ctx.now,
            currency: CURRENCY,
            eventKey,
            month: monthOf(args.at),
            referredId,
            referrerId: referral.referrerId,
            subscriptionId: args.subscriptionId,
        };

        if (args.kind === "paid") {
            // A payment that earns nothing is written as a row of 0 with its ids, so a refund of it is recognised later and does not
            // take back the commission of another period.
            const earnsNothing = async (reason: "no-plan" | "outside-window" | "programme-off" | "set-aside"): Promise<PaymentResult> => {
                await ctx.db.insert("referral_commissions", {
                    ...base,
                    amountMinor: 0,
                    kind: "paid",
                    notEarned: reason,
                    orderId: args.orderId,
                    periodStart: args.periodStart,
                    reversedMinor: 0,
                    transactionId: args.transactionId,
                });

                return result(reason);
            };

            // While the programme is off (`REFERRALS_ENABLED`) a payment earns nothing, and nothing is booked later for it. It is still written as a row of 0, so that a
            // refund of it is recognised and does not take back the commission of a period booked while the programme was on, and the first payment starts the 12 months.
            if (!(await readReferralsEnabled(ctx))) {
                if (referral.firstPaidAt === undefined) {
                    await ctx.db.patch("referrals", referral._id, { firstPaidAt: args.at });
                }

                return earnsNothing("programme-off");
            }

            // Only a payment is set aside: a refund of money that was paid must always take its commission back.
            if (referral.excludedReason !== undefined || referrer.blocked === true || referrer.deletedAt !== undefined) {
                return earnsNothing("set-aside");
            }

            const plan = planByPrice(args.priceId ?? subscription?.priceId);

            if (plan === undefined || plan.priceMinor === 0) {
                ctx.log.warn("referral.unknown_plan", { provider: args.provider });

                return earnsNothing("no-plan");
            }

            if (!earnsAt(referral.firstPaidAt, args.at)) {
                return earnsNothing("outside-window");
            }

            // The same period named twice (a first purchase can send two events, and a checkout may name no subscription).
            const named = { at: args.at, orderId: args.orderId, periodStart: args.periodStart, transactionId: args.transactionId };
            const same = (await periodsOf(ctx, referredId)).find((row) => samePeriod(periodFacts(row), named));

            if (same) {
                // keep what the dropped event knew, so a refund can name either id later
                const fill = {
                    ...(same.orderId === undefined && args.orderId !== undefined ? { orderId: args.orderId } : {}),
                    ...(same.periodStart === undefined && legacyPeriodStart(same.periodKey) === undefined && args.periodStart !== undefined ? { periodStart: args.periodStart } : {}),
                    ...(same.subscriptionId === undefined && args.subscriptionId !== undefined ? { subscriptionId: args.subscriptionId } : {}),
                    ...(same.transactionId === undefined && args.transactionId !== undefined ? { transactionId: args.transactionId } : {}),
                };

                if (Object.keys(fill).length > 0) {
                    await ctx.db.patch("referral_commissions", same._id, fill);
                }

                return result("same-period");
            }

            const amountMinor = commissionOf(plan.priceMinor);

            await ctx.db.insert("referral_commissions", {
                ...base,
                amountMinor,
                kind: "paid",
                orderId: args.orderId,
                periodStart: args.periodStart,
                planId: plan.id,
                priceMinor: plan.priceMinor,
                reversedMinor: 0,
                transactionId: args.transactionId,
            });
            await ctx.db.patch("referral_codes", referrer._id, { earnedMinor: referrer.earnedMinor + amountMinor });

            if (referral.firstPaidAt === undefined) {
                await ctx.db.patch("referrals", referral._id, { firstPaidAt: args.at });
            }

            await feed(ctx, referral.referrerId, "referral.commission", amountMinor);
            ctx.log.info("referral.commission", { amountMinor, referrerId: referral.referrerId });

            return result("booked");
        }

        // A refund or a chargeback takes back the commission of the period it belongs to. The provider's transaction or order id
        // names that period. Without a match, only the newest period goes back, and only while it still holds commission: a second
        // partial refund of the same period must not reach into an older one, so it is recorded for the admin and takes nothing.
        // A chargeback takes the whole period back. A refund takes back its share of the period's commission: `refund_amount` over the
        // refunded payment's `amount_paid`, both gross and in minor units, as the provider documents them
        // (https://docs.creem.io/code/webhooks, section "refund.created"), so tax does not enter the ratio. The share is rounded down, in
        // the partner's favour; a refund of the whole payment takes back the whole commission, and the sum of the reversals of a period stops at
        // its commission. Without usable amounts the whole commission goes back, as it did before the share was read.
        const cause = args.kind === "chargeback" ? "chargeback" : "refund";
        const periods = await periodsOf(ctx, referredId);
        // An order id names a period only when exactly one period carries it: a provider may use one order for every renewal.
        const byOrder = args.orderId === undefined ? [] : periods.filter((row) => row.orderId === args.orderId);
        const matched = (args.transactionId === undefined ? undefined : periods.find((row) => row.transactionId === args.transactionId)) ?? (byOrder.length === 1 ? byOrder[0] : undefined);
        const newest = (args.subscriptionId === undefined ? periods : periods.filter((row) => row.subscriptionId === undefined || row.subscriptionId === args.subscriptionId))[0];
        const period = matched ?? newest;

        if (period === undefined) {
            return result("unknown");
        }

        if (remaining(period) <= 0) {
            if (matched) {
                return result(matched.notEarned === undefined ? "already-reversed" : "not-earned");
            }

            await ctx.db.insert("referral_commissions", {
                ...base,
                amountMinor: 0,
                cause: "unmatched",
                kind: "refund",
                orderId: args.orderId,
                transactionId: args.transactionId,
            });
            ctx.log.warn("referral.refund_unmatched", { referrerId: referral.referrerId });

            return result("unmatched");
        }

        const share = args.kind === "refund" ? refundShareOf(period.amountMinor, args.refundMinor, args.paidMinor) : undefined;

        if (args.kind === "refund" && share === undefined) {
            ctx.log.warn("referral.refund_amount_missing", { referrerId: referral.referrerId });
        }

        const back = await reverseRow(ctx, period, eventKey, args.at, cause, share);

        if (back > 0) {
            await feed(ctx, referral.referrerId, "referral.commission", -back);
        }

        ctx.log.info("referral.refund", { amountMinor: -back, cause, referrerId: referral.referrerId });

        return result("booked");
    });

/** Deletes what an organisation's deletion must take with it: the sealed payout details, the hosts and the addresses kept for the self-referral check. The ledger stays: it is a bookkeeping record. */
export const eraseOrganizationReferral = async (ctx: MutationCtx, organizationId: string): Promise<void> => {
    const [code, details, hosts, referral] = await Promise.all([
        codeOf(ctx, organizationId),
        ctx.db
            .query("payout_details")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first(),
        ctx.db
            .query("org_hosts")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(100),
        referralOf(ctx, organizationId),
    ]);

    await Promise.all([
        // the code stays with its ledger as a bookkeeping record; it takes no sign-ups or commission, and is not payable
        ...(code && code.deletedAt === undefined ? [ctx.db.patch("referral_codes", code._id, { deletedAt: ctx.now })] : []),
        ...(details ? [ctx.db.delete("payout_details", details._id)] : []),
        ...hosts.map((host) => ctx.db.delete("org_hosts", host._id)),
        // the referral row stays for the referrer's counts; the addresses it kept to spot a self-referral do not
        ...(referral ? [ctx.db.patch("referrals", referral._id, { creatorEmail: null, payerEmail: null })] : []),
    ]);
};

/** Deletes an organisation's sealed payout details when its owner's account goes and another member takes over: the bank account is the leaver's (`lunora/auth/index.ts`). */
export const dropPayoutDetails = rlsInternalMutation.input({ organizationId: v.string() }).mutation(async ({ args: { organizationId }, ctx }): Promise<null> => {
    requireRoot(ctx);

    const details = await ctx.db
        .query("payout_details")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    if (details) {
        await ctx.db.delete("payout_details", details._id);
    }

    return null;
});

/**
 * Compares a referral with the members of its referrer, because a referral made by the referrer's own people is a self-referral:
 * when the address of the creator of the referred organisation, or of its payer (the one the provider sent, or the payment customer's), is also a member's of the
 * referrer, the referral becomes a `suspect` and its commission is held off the payable list until the platform admin decides.
 * The members' addresses are read where better-auth's tables can be read (the webhook, the admin list) and handed in. A referral
 * that was decided (`cleared`, or excluded) is left alone. Root shard only.
 */
export const screen = rlsInternalMutation
    .input({ payerEmail: v.optional(v.string().max(320)), referredId: v.string(), referrerEmails: v.array(v.string().max(320)) })
    .mutation(async ({ args: { payerEmail: given, referredId, referrerEmails }, ctx }): Promise<{ suspect: boolean }> => {
        requireRoot(ctx);

        const referral = await referralOf(ctx, referredId);

        if (!referral || referral.excludedReason !== undefined) {
            return { suspect: false };
        }

        if (referral.review !== undefined) {
            return { suspect: referral.review === "suspect" };
        }

        const customers = await ctx.db
            .query("payment_customers")
            .withIndex("by_reference", (q) => q.eq("referenceId", referredId))
            .take(10);
        // The payer: the address the provider's checkout sent, and the account address the payment customer was made with.
        const payers = [normalizeEmail(given), ...customers.map((customer) => normalizeEmail(customer.email))].filter((email): email is string => email !== undefined);
        const members = new Set(referrerEmails.flatMap((email) => normalizeEmail(email) ?? []));
        const own = [normalizeEmail(referral.creatorEmail), normalizeEmail(referral.payerEmail), ...payers];
        const suspect = own.some((email) => email !== undefined && members.has(email));
        const payerEmail = payers[0];

        if (suspect || (payerEmail !== undefined && payerEmail !== referral.payerEmail)) {
            await ctx.db.patch("referrals", referral._id, { ...(payerEmail === undefined ? {} : { payerEmail }), ...(suspect ? { review: "suspect" } : {}) });
        }

        if (suspect) {
            ctx.log.warn("referral.suspect", { referrerId: referral.referrerId });
        }

        return { suspect };
    });

/** The referrals of these referrers that have not been compared with the members of their referrer yet. Root shard only. */
export const screenTargets = rlsInternalQuery
    .input({ referrerIds: v.array(v.string().max(128)) })
    .query(async ({ args: { referrerIds }, ctx }): Promise<{ referredIds: string[]; referrerId: string }[]> => {
        requireRoot(ctx);

        const targets = await Promise.all(
            referrerIds.map(async (referrerId) => {
                const referred = await ctx.db
                    .query("referrals")
                    .withIndex("byReferrer", (q) => q.eq("referrerId", referrerId))
                    .take(SCREEN_REFERRALS_MAX);

                return {
                    referredIds: referred.filter((referral) => referral.review === undefined && referral.excludedReason === undefined).map((referral) => referral.organizationId),
                    referrerId,
                };
            }),
        );

        return targets.filter((target) => target.referredIds.length > 0);
    });

/**
 * Compares the referrals of the listed referrers with their members (`screen`), so the Partner tab shows a suspect before
 * anything is paid, also for a referral whose first payment is yet to come. Platform admin only.
 */
export const adminScreen = action
    .input({ organizationIds: v.array(v.string().max(128)) })
    .use(actionLimit)
    .action(async ({ args: { organizationIds }, ctx }): Promise<{ flagged: number }> => {
        await requirePlatformAdmin(ctx);

        if (organizationIds.length > SCREEN_MAX) {
            throw new LunoraError("VALIDATION_ERROR", `at most ${String(SCREEN_MAX)} organizations at a time`);
        }

        const targets = await ctx.runQuery(internal.referrals.screenTargets, { referrerIds: organizationIds });
        let flagged = 0;

        for (const target of targets) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- one referrer's members at a time
            const referrerEmails = await memberEmails(target.referrerId);

            for (const referredId of target.referredIds) {
                // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- each answer is counted in order
                const { suspect } = await ctx.runMutation(internal.referrals.screen, { referredId, referrerEmails });

                flagged += suspect ? 1 : 0;
            }
        }

        ctx.log.info("referral.screened", { flagged, referrers: targets.length });

        return { flagged };
    });

interface Held {
    /** What the suspect referrals of the referrer hold in the ledger: not payable until the admin decides. */
    heldMinor: number;
    /** The referred organisations under review. */
    suspects: string[];
}

/** The commission held per referrer: the net ledger of every referral that is still a suspect. */
const heldByReferrer = async (ctx: Pick<QueryCtx, "db">): Promise<Map<string, Held>> => {
    const suspects = (
        await ctx.db
            .query("referrals")
            .withIndex("byReview", (q) => q.eq("review", "suspect"))
            .take(ADMIN_MAX)
    ).filter((referral) => referral.excludedReason === undefined);
    const nets = await Promise.all(
        suspects.map(async (referral) => {
            const rows = await ctx.db
                .query("referral_commissions")
                .withIndex("byReferred", (q) => q.eq("referredId", referral.organizationId))
                .take(LEDGER_MAX);

            return rows.reduce((sum, row) => sum + row.amountMinor, 0);
        }),
    );
    const held = new Map<string, Held>();

    for (const [index, referral] of suspects.entries()) {
        const entry = held.get(referral.referrerId) ?? { heldMinor: 0, suspects: [] };

        entry.heldMinor += Math.max(0, nets[index] ?? 0);
        entry.suspects.push(referral.organizationId);
        held.set(referral.referrerId, entry);
    }

    return held;
};

/**
 * The platform admin decides on a suspect referral: `clear` makes its commission payable, `block` excludes the referral and takes
 * back what it earned (paid out or not; what was paid carries over as a negative amount). Platform admin only.
 */
export const adminReview = rlsMutation
    .input({ decision: v.union(v.literal("clear"), v.literal("block")), referredId: v.string().max(128) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { decision, referredId }, ctx }): Promise<null> => {
        const adminId = await requirePlatformAdmin(ctx);
        const referral = await referralOf(ctx, referredId);

        if (!referral || referral.review !== "suspect" || referral.excludedReason !== undefined) {
            throw new LunoraError("NOT_FOUND", "this organization has no referral under review");
        }

        if (decision === "clear") {
            await ctx.db.patch("referrals", referral._id, { review: "cleared" });
        } else {
            await exclude(ctx, referral, "suspect");
        }

        ctx.log.info("referral.reviewed", { adminId, decision, referrerId: referral.referrerId });

        return null;
    });

export interface MyReferral {
    blocked: boolean;
    code?: string;
    earnedMinor: number;
    /** Whether payout details can be kept: the key to seal them with is set. */
    canStoreDetails: boolean;
    hasDetails: boolean;
    openMinor: number;
    paidMinor: number;
    paying: number;
    signedUp: number;
}

/** What the organisation's referral page shows: the code, the counts and the money. Owners and admins. */
export const mine = rlsQuery.query(async ({ ctx }): Promise<MyReferral> => {
    const { organizationId } = await requireRootAction(ctx, "referrals.read");

    await requireReferralsEnabled(ctx);

    const [row, referred, details] = await Promise.all([
        codeOf(ctx, organizationId),
        ctx.db
            .query("referrals")
            .withIndex("byReferrer", (q) => q.eq("referrerId", organizationId))
            .take(LEDGER_MAX),
        ctx.db
            .query("payout_details")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first(),
    ]);
    const counted = referred.filter((referral) => referral.excludedReason === undefined);

    return {
        blocked: row?.blocked === true,
        canStoreDetails: await isSecretBoxAvailable(ctx),
        ...(row ? { code: row.code } : {}),
        earnedMinor: row?.earnedMinor ?? 0,
        hasDetails: details !== null,
        openMinor: openMinor(row?.earnedMinor ?? 0, row?.paidMinor ?? 0),
        paidMinor: row?.paidMinor ?? 0,
        paying: counted.filter((referral) => referral.firstPaidAt !== undefined).length,
        signedUp: counted.length,
    };
});

export interface PayoutDetails {
    holder: string;
    iban: string;
    vatId?: string;
}

const parseDetails = (text: string): PayoutDetails | undefined => {
    try {
        const value = JSON.parse(text) as Partial<PayoutDetails>;

        return typeof value.holder === "string" && typeof value.iban === "string"
            ? { holder: value.holder, iban: value.iban, ...(typeof value.vatId === "string" ? { vatId: value.vatId } : {}) }
            : undefined;
    } catch {
        return undefined;
    }
};

export const storeDetails = rlsInternalMutation.input({ organizationId: v.string(), sealed: v.string().max(2000) }).mutation(async ({ args: { organizationId, sealed }, ctx }): Promise<null> => {
    requireRoot(ctx);

    const row = await ctx.db
        .query("payout_details")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    if (row) {
        await ctx.db.patch("payout_details", row._id, { sealed, updatedAt: ctx.now });
    } else {
        await ctx.db.insert("payout_details", { organizationId, sealed, updatedAt: ctx.now });
    }

    ctx.log.info("referral.details_saved", { organizationId });

    return null;
});

export const sealedDetails = rlsInternalQuery.input({ organizationId: v.string() }).query(async ({ args: { organizationId }, ctx }): Promise<string | null> => {
    requireRoot(ctx);

    const row = await ctx.db
        .query("payout_details")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    return row?.sealed ?? null;
});

const clean = (value: string, max: number): string => value.trim().replaceAll(/\s+/g, " ").slice(0, max);

/**
 * Saves the referrer's payout details, sealed: the holder, the IBAN and a VAT id if there is one. An owner only. The text goes
 * in sealed and never comes back to anyone but an owner (`payoutDetails`) or the platform admin.
 */
export const savePayoutDetails = action
    .input({ holder: v.string().max(200), iban: v.string().max(60), vatId: v.optional(v.string().max(40)) })
    .use(actionLimit)
    .action(async ({ args, ctx }): Promise<{ saved: true }> => {
        const { organizationId } = await requireRootAction(ctx, "referrals.payout");

        await requireReferralsEnabled(ctx);

        const holder = clean(args.holder, 120);
        const iban = normalizeIban(args.iban);
        const vatId = clean(args.vatId ?? "", 20).toUpperCase();

        if (holder === "" || iban === undefined || (vatId !== "" && !/^[A-Z]{2}[A-Z0-9]{2,18}$/.test(vatId))) {
            throw new LunoraError("VALIDATION_ERROR", "holder, a valid IBAN and, if given, a VAT id are needed");
        }

        let sealed: string;

        try {
            sealed = await seal(ctx, DETAILS_KIND, organizationId, JSON.stringify({ holder, iban, ...(vatId === "" ? {} : { vatId }) } satisfies PayoutDetails));
        } catch (error) {
            if (error instanceof Error && error.message === SECRET_BOX_UNAVAILABLE) {
                throw new LunoraError("SERVICE_UNAVAILABLE", "payout details cannot be stored here yet");
            }

            throw error;
        }

        await ctx.runMutation(internal.referrals.storeDetails, { organizationId, sealed });
        ctx.log.info("referral.details_submitted", { organizationId });

        return { saved: true };
    });

/**
 * Opens an organisation's stored payout details. `unreadable` when a sealed text is stored and no key opens it (the key was
 * rotated without `DATA_ENCRYPTION_KEY_PREVIOUS`, or the text is damaged): logged with a fixed code, never the value.
 */
const readDetails = async (ctx: ActionCtx, organizationId: string, sealed: string): Promise<PayoutDetails | "unreadable"> => {
    const text = await open(ctx, DETAILS_KIND, organizationId, sealed);
    const found = text === undefined ? undefined : parseDetails(text);

    if (found === undefined) {
        ctx.log.error("referral.details_unreadable", { code: SECRET_UNREADABLE, organizationId });

        return "unreadable";
    }

    return found;
};

/** The organisation's own payout details, for its owner to correct. Null when none are stored, or none can be read (it enters them again). */
export const payoutDetails = action.use(actionLimit).action(async ({ ctx }): Promise<PayoutDetails | null> => {
    const { organizationId } = await requireRootAction(ctx, "referrals.payout");

    await requireReferralsEnabled(ctx);

    const sealed = await ctx.runQuery(internal.referrals.sealedDetails, { organizationId });
    const found = sealed === null ? undefined : await readDetails(ctx, organizationId, sealed);

    ctx.log.info("referral.details_read", { organizationId });

    return found === undefined || found === "unreadable" ? null : found;
});

export interface PartnerRow {
    blocked: boolean;
    /** The referrer organisation was deleted: its ledger stays, and nothing of it is payable. */
    deleted: boolean;
    /** Payout details are stored but no key opens them (known from the key id the sealed text names). */
    detailsUnreadable: boolean;
    hasDetails: boolean;
    /** What suspect referrals hold: part of `openMinor`, not payable until the admin decides. */
    heldMinor: number;
    monthMinor: number;
    /** What is earned and not paid out, held amounts included; below zero when a referral was taken back after it was paid. */
    openMinor: number;
    organizationId: string;
    paidMinor: number;
    /** Whether `payableMinor` (the open amount less what is held) reaches the minimum, and the referrer is not blocked. */
    payable: boolean;
    payableMinor: number;
    /** The referred organisations the admin has to clear or block. */
    suspects: string[];
    /** Refunds of the month that named no period of the ledger and took nothing back. */
    unmatched: number;
}

/**
 * The monthly payout list: every referrer with something earned in `month` (`YYYY-MM`, UTC) or something still open, with the
 * open amount, whether it is payable (25 EUR or more; a smaller amount carries over), and whether payout details are stored.
 * Platform admin only.
 */
export const adminPartners = rlsQuery.input({ month: v.string().max(7) }).query(async ({ args: { month }, ctx }): Promise<{ minMinor: number; month: string; more: boolean; rows: PartnerRow[] }> => {
    await requirePlatformAdmin(ctx);

    if (!isMonth(month)) {
        throw new LunoraError("VALIDATION_ERROR", "month must look like 2026-12");
    }

    const [codes, activity, details, held] = await Promise.all([
        ctx.db.query("referral_codes").take(ADMIN_MAX + 1),
        ctx.db
            .query("referral_commissions")
            .withIndex("byMonth", (q) => q.eq("month", month))
            .take(LEDGER_MAX),
        ctx.db.query("payout_details").take(ADMIN_MAX + 1),
        heldByReferrer(ctx),
    ]);
    const earnedIn = new Map<string, number>();
    const unmatchedIn = new Map<string, number>();

    for (const row of activity) {
        earnedIn.set(row.referrerId, (earnedIn.get(row.referrerId) ?? 0) + row.amountMinor);

        if (row.cause === "unmatched") {
            unmatchedIn.set(row.referrerId, (unmatchedIn.get(row.referrerId) ?? 0) + 1);
        }
    }

    const states = new Map(await Promise.all(details.map(async (row) => [row.organizationId, await sealedState(ctx, row.sealed)] as const)));
    const rows = codes
        .slice(0, ADMIN_MAX)
        .map((row): PartnerRow => {
            const open = openMinor(row.earnedMinor, row.paidMinor);
            const heldHere = held.get(row.organizationId);
            const payableMinor = open - (heldHere?.heldMinor ?? 0);

            return {
                blocked: row.blocked === true,
                deleted: row.deletedAt !== undefined,
                detailsUnreadable: states.get(row.organizationId) === "unreadable",
                hasDetails: states.has(row.organizationId),
                heldMinor: heldHere?.heldMinor ?? 0,
                monthMinor: earnedIn.get(row.organizationId) ?? 0,
                openMinor: open,
                organizationId: row.organizationId,
                paidMinor: row.paidMinor,
                payable: row.blocked !== true && row.deletedAt === undefined && isPayable(payableMinor),
                payableMinor,
                suspects: heldHere?.suspects ?? [],
                unmatched: unmatchedIn.get(row.organizationId) ?? 0,
            };
        })
        .filter((row) => row.monthMinor !== 0 || row.openMinor !== 0 || row.suspects.length > 0 || row.unmatched > 0);

    return { minMinor: MIN_PAYOUT_MINOR, month, more: codes.length > ADMIN_MAX, rows };
});

/** The names of organisations, for the admin list. Apart from `adminPartners` so the list itself reads nothing outside the root tables. */
export const adminNames = rlsQuery.input({ organizationIds: v.array(v.string().max(128)) }).query(async ({ args: { organizationIds }, ctx }): Promise<Record<string, string>> => {
    await requirePlatformAdmin(ctx);

    if (organizationIds.length === 0 || organizationIds.length > ADMIN_MAX) {
        return {};
    }

    const { page } = await ctx.db.saas_organizations.findMany({ where: { organizationId: { in: organizationIds } } });

    // A deleted organisation has no name any more; the page then shows its id.
    return Object.fromEntries(page.filter((organization) => organization.name !== "").map((organization) => [organization.organizationId, organization.name]));
});

/**
 * Marks what is payable for a referrer as paid (what is open, less what suspect referrals hold), with the date and the bank
 * reference. The amount is the one the admin saw: it is recomputed here, and a list that changed since (a refund, another payment,
 * a decision on a suspect) is refused rather than paid short or long. Only a payable amount (25 EUR or more) of a referrer who is
 * not blocked.
 */
export const adminMarkPaid = rlsMutation
    .input({ amountMinor: v.number(), organizationId: v.string().max(128), paidAt: v.number(), reference: v.string().max(MAX_REFERENCE) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ openMinor: number }> => {
        const adminId = await requirePlatformAdmin(ctx);
        const row = await codeOf(ctx, args.organizationId);
        const reference = clean(args.reference, MAX_REFERENCE);

        if (!row) {
            throw new LunoraError("NOT_FOUND", "this organization has no referral code");
        }

        // What suspect referrals hold is not payable until the admin has decided on them.
        const heldMinor = (await heldByReferrer(ctx)).get(args.organizationId)?.heldMinor ?? 0;
        const open = openMinor(row.earnedMinor, row.paidMinor) - heldMinor;

        if (row.blocked === true || row.deletedAt !== undefined || !isPayable(open)) {
            throw new LunoraError("UNPROCESSABLE", "nothing is payable for this referrer");
        }

        if (open !== args.amountMinor) {
            throw new LunoraError("CONFLICT", "the payable amount changed since the list was read; read it again");
        }

        if (reference === "" || !Number.isFinite(args.paidAt) || args.paidAt > ctx.now + 24 * 60 * 60 * 1000) {
            throw new LunoraError("VALIDATION_ERROR", "a reference and a date that is not in the future are needed");
        }

        await ctx.db.insert("referral_payouts", {
            adminId,
            amountMinor: open,
            createdAt: ctx.now,
            paidAt: args.paidAt,
            reference,
            referrerId: args.organizationId,
        });
        await ctx.db.patch("referral_codes", row._id, { paidMinor: row.paidMinor + open });
        await feed(ctx, args.organizationId, "referral.paid", open);
        ctx.log.info("referral.paid", { adminId, amountMinor: open, organizationId: args.organizationId });

        return { openMinor: heldMinor };
    });

/** Blocks a referrer (no more commission is booked for it, and nothing is paid out) or lifts the block. Platform admin only. */
export const adminBlock = rlsMutation
    .input({ blocked: v.boolean(), organizationId: v.string().max(128) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { blocked, organizationId }, ctx }): Promise<null> => {
        const adminId = await requirePlatformAdmin(ctx);
        const row = await codeOf(ctx, organizationId);

        if (!row) {
            throw new LunoraError("NOT_FOUND", "this organization has no referral code");
        }

        await ctx.db.patch("referral_codes", row._id, { blocked });
        ctx.log.info("referral.blocked", { adminId, blocked, organizationId });

        return null;
    });

export const exportRows = rlsInternalQuery.input({ month: v.string().max(7) }).query(
    async ({
        args: { month },
        ctx,
    }): Promise<{
        details: Record<string, string>;
        rows: { blocked: boolean; held: number; monthMinor: number; open: number; organizationId: string }[];
    }> => {
        requireRoot(ctx);

        const [codes, activity, details, held] = await Promise.all([
            ctx.db.query("referral_codes").take(ADMIN_MAX),
            ctx.db
                .query("referral_commissions")
                .withIndex("byMonth", (q) => q.eq("month", month))
                .take(LEDGER_MAX),
            ctx.db.query("payout_details").take(ADMIN_MAX),
            heldByReferrer(ctx),
        ]);
        const earnedIn = new Map<string, number>();

        for (const row of activity) {
            earnedIn.set(row.referrerId, (earnedIn.get(row.referrerId) ?? 0) + row.amountMinor);
        }

        return {
            details: Object.fromEntries(details.map((row) => [row.organizationId, row.sealed])),
            rows: codes.map((row) => ({
                blocked: row.blocked === true || row.deletedAt !== undefined,
                held: held.get(row.organizationId)?.heldMinor ?? 0,
                monthMinor: earnedIn.get(row.organizationId) ?? 0,
                open: openMinor(row.earnedMinor, row.paidMinor),
                organizationId: row.organizationId,
            })),
        };
    },
);

/**
 * The payout list of a month as CSV, with each payable referrer's holder, IBAN and VAT id. `open_minor` is what is earned and not
 * paid, `held_minor` the part of it that suspect referrals hold, and `payable` says whether the rest reaches the minimum. Details
 * a key cannot open show `Angaben nicht lesbar` where the holder would be. Platform admin only, and every call is logged: it opens
 * the sealed details of everyone it lists. Written by `toCsv` (`,` between fields), so a formula in a
 * field is made harmless the way every other export does it.
 */
export const adminExport = action
    .input({ month: v.string().max(7) })
    .use(actionLimit)
    .action(async ({ args: { month }, ctx }): Promise<{ csv: string; filename: string }> => {
        await requirePlatformAdmin(ctx);

        if (!isMonth(month)) {
            throw new LunoraError("VALIDATION_ERROR", "month must look like 2026-12");
        }

        const { details, rows } = await ctx.runQuery(internal.referrals.exportRows, { month });
        const lines: (number | string)[][] = [];

        for (const row of rows.filter((entry) => entry.monthMinor !== 0 || entry.open !== 0 || entry.held !== 0)) {
            const payable = !row.blocked && isPayable(row.open - row.held);
            const sealed = payable ? details[row.organizationId] : undefined;
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- one referrer after another keeps the list in order
            const found = sealed === undefined ? undefined : await readDetails(ctx, row.organizationId, sealed);

            lines.push([
                row.organizationId,
                row.monthMinor,
                row.open,
                payable ? "yes" : "no",
                found === "unreadable" ? DETAILS_UNREADABLE : (found?.holder ?? ""),
                typeof found === "object" ? found.iban : "",
                typeof found === "object" ? (found.vatId ?? "") : "",
                row.held,
            ]);
        }

        ctx.log.info("referral.exported", { month, rows: lines.length });

        return {
            csv: toCsv(["organisation", "month_minor", "open_minor", "payable", "holder", "iban", "vat_id", "held_minor"], lines, ","),
            filename: `partner-${month}.csv`,
        };
    });

/** One referrer's payout details for the admin who is about to pay, logged like the export. `{ unreadable: true }` when they are stored and no key opens them. Platform admin only. */
export const adminPayoutDetails = action
    .input({ organizationId: v.string().max(128) })
    .use(actionLimit)
    .action(async ({ args: { organizationId }, ctx }): Promise<PayoutDetails | { unreadable: true } | null> => {
        await requirePlatformAdmin(ctx);

        const sealed = await ctx.runQuery(internal.referrals.sealedDetails, { organizationId });
        const found = sealed === null ? undefined : await readDetails(ctx, organizationId, sealed);

        ctx.log.info("referral.details_viewed", { organizationId });

        return found === undefined ? null : found === "unreadable" ? { unreadable: true } : found;
    });
