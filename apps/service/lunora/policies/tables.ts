/**
 * The names of the tables the row-level security policies cover, as plain data (no `_generated` import), so the generator of
 * `docs/authz-matrix.md` and the tests can read them.
 */

/** The ten tables that hold several organisations' rows side by side (stage 1 of the row-level security rollout). */
export const SHARED_TABLES = [
    "contact_caps",
    "payment_subscriptions",
    "payout_details",
    "presence_present",
    "referral_codes",
    "referral_commissions",
    "referral_payouts",
    "referrals",
    "saas_organizations",
    "trials",
] as const;

export type SharedTable = (typeof SHARED_TABLES)[number];

/**
 * The 27 tables of one organisation each, `.shardBy("organizationId")` (stage 2 of the rollout). The shard already is the tenant, so what
 * their policies add is the caller: a role, a client, a share link, a token.
 */
export const ORGANIZATION_TABLES = [
    "alert_channels",
    "check_allowance",
    "client_contacts",
    "client_invites",
    "client_reports",
    "clients",
    "finding_states",
    "legal_texts",
    "manual_checks",
    "org_settings",
    "page_changes",
    "page_facts",
    "report_opt_outs",
    "run_reports",
    "runs",
    "saas_activity",
    "saas_projects",
    "site_a11y_pages",
    "site_check_headers",
    "site_inventory",
    "site_links",
    "site_logins",
    "site_pages",
    "sites",
    "statement_answers",
    "terms_acceptances",
    "terms_answers",
] as const;

export type OrganizationTable = (typeof ORGANIZATION_TABLES)[number];

/**
 * The fourteen root tables no organisation owns and no stage above covers (stage 3 of the rollout): the free check's counters, snapshots and block list, the daily
 * metrics, the billing and seat holds, the hosts of the trial and referral rules, and the payment store's own tables. Only the system's functions
 * reach them (the scheduler, the queue, the webhook, the Worker's routes and better-auth's hooks, all through internal functions), so their one grant is
 * `systemPolicies`; the one public read is `metrics.daily` for the platform admin (`tenant.ts`).
 *
 * `ratelimit_buckets` is the fifteenth table the schema protects and is not here: it is `.public()` (`lunora/ratelimit/schema.ts`), because the rate
 * limiter's middleware reads it on every builder.
 */
export const ROOT_TABLES = [
    // The owners mailed about a billing incident, one row per incident key (`billing-notices.ts`); no organisation's data, internal claims only.
    "billing_notices",
    // One in-flight checkout per organisation, by `referenceId` (`payment/index.ts`); only the checkout action's internal mutations reach it.
    "checkout_holds",
    // Daily counts of product events with no organisation, address or person (`metrics.ts`); written by internal functions, read by the platform admin (`tenant.ts`).
    "daily_counters",
    // A pending invitation's seat: the invited address and the organisation (`seats.ts`); better-auth's hooks call it through the shard client.
    "invitation_holds",
    // The verified hosts of organisations, for the referral host rule (`referrals.ts`); internal functions and the organisation's deletion.
    "org_hosts",
    // The payment store's tables below come from the package's schema extension. Customers carry an organisation (`referenceId`) and an address; `referrals.screen` reads them.
    "payment_customers",
    // Provider events by id, written by the webhook's store only.
    "payment_events",
    // The revisions of a reference's entitlements, written by the store only.
    "payment_referenceRevisions",
    // Checkout sessions by organisation, written by the store only.
    "payment_sessions",
    // Metered usage by organisation, written by the store only.
    "payment_usageEvents",
    // The hosts the free check does not read, written on an objection (`public-checks.ts`); the operator's internal functions and the check's lookup.
    "public_check_blocks",
    // A public website's report behind a random link and no visitor data (`public-checks.ts`); the Worker's routes reach it through internal functions.
    "public_check_snapshots",
    // The hosts organisations with a trial verified, for the one-trial rule (`trials.ts`); internal functions and the trial's prune.
    "trial_hosts",
    // The free check's and the organisation cap's counters, keyed by an address range (`abuse.ts`); internal functions only.
    "usage_counters",
] as const;

export type RootTable = (typeof ROOT_TABLES)[number];

export const OPERATIONS = ["read", "insert", "update", "delete"] as const;
export type Operation = (typeof OPERATIONS)[number];
