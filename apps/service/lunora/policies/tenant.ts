/**
 * The policies of the PUBLIC functions that reach the tables several organisations share (the root shard and the global table), the one root
 * table a public function reads (`daily_counters`), and, after them, the policies of the per-organisation tables (`organization.ts`).
 *
 * They say what the guard of each function already says (`requirePlatformAdmin`, `requireRootAction`, `billingReference`, the presence
 * tenant), as a second net on the rows: a function that reads the wrong table, or forgets its guard, sees nothing instead of
 * another organisation's rows. A policy that filters returns EMPTY lists, it does not fail, so every key below is the one the
 * function's own read uses (`tests/unit/rls-policies.test.ts` pins each).
 *
 * There is no grant for a caller without an identity here: anonymous callers are refused on every shard, and the system's own work
 * (webhooks, scheduler jobs, erasure) runs the INTERNAL functions, which carry `systemPolicies`.
 * An operation with no policy is refused: a public function writes only where a policy below says so.
 */
import { definePolicy } from "#lunora/_generated/server.js";

import { isAdmin, isAdminAnywhere, memberOrganization, organizationFor, presenceTenantOf, staffOrganization } from "./caller.js";
import type { PolicyAuth, PolicyCtx } from "./caller.js";
import { organizationPolicies } from "./organization.js";

/** Every row, for the platform admin on the root shard; nothing for anyone else. */
const adminOnly = ({ auth, ctx }: { auth: PolicyAuth; ctx: PolicyCtx }): boolean => isAdmin(auth, ctx);

const sharedPolicies = [
    // The caps a platform admin sets for an organisation (`contact-caps.adminCaps`, `adminSet`).
    definePolicy<"contact_caps", PolicyCtx>({ on: "read", table: "contact_caps", when: adminOnly }),
    definePolicy<"contact_caps", PolicyCtx>({ on: "insert", table: "contact_caps", when: adminOnly }),
    definePolicy<"contact_caps", PolicyCtx>({ on: "update", table: "contact_caps", when: adminOnly }),

    // The trials the admin screen lists, ends and extends (`trials.adminTrials`, `adminEnd`, `adminExtend`).
    definePolicy<"trials", PolicyCtx>({ on: "read", table: "trials", when: adminOnly }),
    definePolicy<"trials", PolicyCtx>({ on: "update", table: "trials", when: adminOnly }),

    // An organisation's referral code: its owner and admins read their own (`referrals.mine`); the platform admin reads and changes all.
    definePolicy<"referral_codes", PolicyCtx>({
        on: "read",
        table: "referral_codes",
        when: ({ auth, ctx }) => {
            const organizationId = organizationFor(auth, "referrals.read");

            return isAdmin(auth, ctx) || (organizationId !== undefined && { organizationId });
        },
    }),
    definePolicy<"referral_codes", PolicyCtx>({ on: "update", table: "referral_codes", when: adminOnly }),

    // Who was referred by whom: the referrer reads its own (`referrals.mine`), keyed by the referrer; the admin reads and reviews all.
    definePolicy<"referrals", PolicyCtx>({
        on: "read",
        table: "referrals",
        when: ({ auth, ctx }) => {
            const referrerId = organizationFor(auth, "referrals.read");

            return isAdmin(auth, ctx) || (referrerId !== undefined && { referrerId });
        },
    }),
    definePolicy<"referrals", PolicyCtx>({ on: "update", table: "referrals", when: adminOnly }),

    // The commission ledger is the admin's: a referrer sees the totals on its code, never the rows.
    definePolicy<"referral_commissions", PolicyCtx>({ on: "read", table: "referral_commissions", when: adminOnly }),
    definePolicy<"referral_commissions", PolicyCtx>({ on: "insert", table: "referral_commissions", when: adminOnly }),
    definePolicy<"referral_commissions", PolicyCtx>({ on: "update", table: "referral_commissions", when: adminOnly }),

    // The payouts the admin marks paid (`referrals.adminMarkPaid`).
    definePolicy<"referral_payouts", PolicyCtx>({ on: "read", table: "referral_payouts", when: adminOnly }),
    definePolicy<"referral_payouts", PolicyCtx>({ on: "insert", table: "referral_payouts", when: adminOnly }),

    // A referrer's sealed payout details: the admin's list shows who has them (`adminPartners`), the referral page whether the
    // organisation does (`mine`, for the roles that read it). Writing them is `referrals.storeDetails`, an internal function.
    definePolicy<"payout_details", PolicyCtx>({
        on: "read",
        table: "payout_details",
        when: ({ auth, ctx }) => {
            const organizationId = organizationFor(auth, "referrals.read");

            return isAdmin(auth, ctx) || (organizationId !== undefined && { organizationId });
        },
    }),

    // Billing: an organisation's members read its own subscriptions (`payment.mySubscriptions`, any role but a client's); the platform
    // admin reads all of them (`adminSubscriptions`, `adminPastDueSubscriptions`). The webhook writes them through `ctx.payments`.
    definePolicy<"payment_subscriptions", PolicyCtx>({
        on: "read",
        table: "payment_subscriptions",
        when: ({ auth, ctx }) => {
            const referenceId = staffOrganization(auth);

            return isAdmin(auth, ctx) || (referenceId !== undefined && { referenceId });
        },
    }),

    // The organisations' projection (a `.global()` table, read from D1 on every shard): the admin reads all of it, on any shard; anyone
    // signed in reads the row of the organisation they act in, a client of an agency included (`saas.me`).
    definePolicy<"saas_organizations", PolicyCtx>({
        on: "read",
        table: "saas_organizations",
        when: ({ auth }) => {
            const organizationId = memberOrganization(auth);

            return isAdminAnywhere(auth) || (organizationId !== undefined && { organizationId });
        },
    }),

    // The daily counters of product events: the platform admin reads a range of days (`metrics.daily`). Writing them is `metrics.increment` and `prune`, internal.
    definePolicy<"daily_counters", PolicyCtx>({ on: "read", table: "daily_counters", when: adminOnly }),

    // Presence rooms are filed under the caller's tenant (`presence.heartbeat`, `leave`, `listPresent`), and a row stays in it.
    ...(["read", "insert", "update", "delete"] as const).map((on) =>
        definePolicy<"presence_present", PolicyCtx>({
            on,
            table: "presence_present",
            when: ({ auth }) => {
                const tenantId = presenceTenantOf(auth);

                return tenantId !== undefined && { tenantId };
            },
        }),
    ),
];

export const tenantPolicies = [...sharedPolicies, ...organizationPolicies];
