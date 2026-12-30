/**
 * The functions of stage 3 of the row-level security rollout: every function that reaches one of the fourteen root tables no organisation owns
 * (`ROOT_TABLES` in `lunora/policies`) and is not on the lists of the two stages before, as `module -> public and internal export names`.
 *
 * 23 functions in 6 files (1 public, 22 internal). Almost every root table is reached by internal functions only, which take the system policies
 * (`rlsInternalQuery`, `rlsInternalMutation`); the one public read is `metrics.daily` (the platform admin's daily counters). The functions of
 * stage 1 that reach `trial_hosts`, `org_hosts` and `payment_customers` (`trials`, `referrals`) are on stage 1's list already.
 * `tests/unit/authz.test.ts` fails when a function of this list does not use its builder, when a procedure of these files is on no list, and when a
 * procedure outside the files of the three stages names one of the tables.
 */
export const STAGE_THREE: Record<string, { internal: string[]; public: string[] }> = {
    abuse: { internal: ["sweep", "take"], public: [] },
    "billing-notices": { internal: ["claim", "release"], public: [] },
    metrics: { internal: ["increment", "prune", "toolCalled"], public: ["daily"] },
    "payment/index": { internal: ["customerOfReference", "deleteCustomer", "holdCheckout", "settleCheckoutHold"], public: [] },
    "public-checks": { internal: ["blockHost", "blocked", "find", "prune", "read", "recent", "removeHost", "save", "unblockHost"], public: [] },
    seats: { internal: ["holdInvitationSeat", "releaseInvitationSeat"], public: [] },
};

/**
 * The procedures that carry no policy step although they are not actions, and why. They are the only ones: `tests/unit/authz.test.ts` fails for
 * any other function that has none, so a new procedure has to take a builder of `lunora/policies` or be listed here by someone who looked.
 */
export const NO_STEP: Record<string, string> = {
    "alerts.requestUnsubscribe": "reads and writes no table: it schedules the mail that carries the signed link",
    "monthly-report.requestUnsubscribe": "reads and writes no table: it schedules the mail that carries the signed link",
    "result-mails.requestSwitchOff": "reads and writes no table: it schedules the change the signed link asked for",
    "ratelimit/index.check": "reads `ratelimit_buckets` only, which is `.public()`: the rate limiter's middleware reaches it on every builder",
    "ratelimit/index.consume": "writes `ratelimit_buckets` only, which is `.public()`",
    "ratelimit/index.readBucket": "reads `ratelimit_buckets` only, which is `.public()`",
    "ratelimit/index.reset": "writes `ratelimit_buckets` only, which is `.public()`",
    "ratelimit/index.writeBucket": "writes `ratelimit_buckets` only, which is `.public()`",
};
