/**
 * The functions of stage 1 of the row-level security rollout: every function that reaches one of the ten tables that hold several
 * organisations' rows (`SHARED_TABLES` in `lunora/policies`), as `module -> public and internal export names`.
 *
 * 45 functions in 8 files, counted against the generated `api.ts` and `internal.ts`. `tests/unit/authz.test.ts` fails when a function of this list does not use the shared builder, and when a
 * procedure outside these 8 files names one of the tables (as a string or as `db.table`). The one helper outside them that reads a shared table is `lib/organization-known.ts`,
 * which only `contact-caps` imports; the test lists it by name.
 */
export const STAGE_ONE: Record<string, { internal: string[]; public: string[] }> = {
    "payment/index": { internal: [], public: ["adminPastDueSubscriptions", "adminSubscriptions", "mySubscriptions"] },
    "presence/index": { internal: ["sweep"], public: ["heartbeat", "leave", "listPresent"] },
    privacy: { internal: ["eraseOrganization", "eraseOrganizationAttempt"], public: [] },
    referrals: {
        internal: ["attribute", "dropPayoutDetails", "exportRows", "noteHost", "recordPayment", "referrerOf", "register", "screen", "screenTargets", "sealedDetails", "storeDetails"],
        public: ["adminBlock", "adminMarkPaid", "adminNames", "adminPartners", "adminReview", "mine"],
    },
    retention: { internal: ["blankDeletedNames", "pruneOrganizations"], public: [] },
    "saas/index": { internal: ["syncOrganization", "syncOrganizationPlan"], public: ["listOrganizations", "me", "organizationTotals"] },
    trials: { internal: ["end", "forgetUser", "noteHost", "prune", "reminderTarget", "runningEnd", "start"], public: ["adminEnd", "adminExtend", "adminTrials"] },
    "contact-caps": { internal: [], public: ["adminCaps", "adminSet"] },
};

/**
 * The other procedures exported from the same 8 files, which take no shared builder, and why. A procedure of these files that is on neither
 * this list nor `STAGE_ONE` fails `tests/unit/authz.test.ts`: a new function that reads a table through a same-file helper (`codeOf`,
 * `trialOf`, `withOrganizations`, ...) must be put on a builder, or listed here by someone who looked.
 */
export const STAGE_ONE_EXEMPT: Record<string, { names: string[]; reason: string }[]> = {
    "payment/index": [
        {
            names: ["cancelAllForOrganization", "check", "checkout", "forgetCustomer", "portal", "processWebhook", "regrade", "remindTrial", "seatAllowance", "track"],
            reason: "actions: the payment tables are read through `ctx.payments` (its store unwraps the guard) and the shared tables only through covered internal functions",
        },
    ],
    referrals: [
        {
            names: ["adminExport", "adminPayoutDetails", "adminScreen", "payoutDetails", "savePayoutDetails"],
            reason: "actions: they reach the referral tables only through the covered internal functions (`exportRows`, `sealedDetails`, `storeDetails`, `screen`, `screenTargets`)",
        },
    ],
};
