/**
 * The plan catalog — the ONE list of plans, prices and features.
 *
 * The pricing page (`src/routes/settings.billing.tsx`) renders it and
 * `lunora/server.ts` derives the payment entitlements from it, so a plan id,
 * price id or feature name cannot mean one thing to the page and another to
 * `ctx.payments.check`. Plain data and one pure function, with no imports, so the
 * browser bundle can take it without pulling in anything server-side.
 *
 * Replace the `price_*` ids with your provider's.
 */

/**
 * The metered feature `ctx.payments.track` records and `ctx.payments.check` reads:
 * one site check ("check now" or a scheduled run). One name, shared by the
 * catalog's limit key and both payment functions.
 */
export const CHECKS = "checks";

/** The most pages one check reads in all: the fixed pages (start page, navigation, legal and pinned pages) and the sample together. The engine's `MAX_SAMPLE_PAGES`. */
export const MAX_PAGES_PER_CHECK = 150;

/** How often a site may be checked on a schedule. Order is the order of the plans' reach. */
export const CADENCES = ["monthly", "weekly", "daily"] as const;
export type Cadence = (typeof CADENCES)[number];

/** Pages of the accessibility scan every check reads first (the authority's sample); they count in `a11yPages` and are no part of the rotation. */
export const A11Y_SAMPLE_PAGES = 10;

/** What a plan lets an organisation do. Enforced where the thing is created, from the organisation's plan. */
export interface PlanLimits {
    /**
     * Pages in the accessibility scan's rotation of one site, the sample's `A11Y_SAMPLE_PAGES` included: the pages the checks read over
     * several runs. Never a number of pages one check reads (`a11yPagesPerRun`), and not what the pricing says a check covers.
     */
    a11yPages: number;
    /** Pages beyond the sample's that one check reads in the browser for the rotation, at most 60 to a batch of the engine. Each batch is one engine call of up to 45 s. */
    a11yPagesPerRun: number;
    /** Mail alerts after a run. */
    alerts: boolean;
    /** The HTTP API and the organisation's API keys (`lunora/api-keys.ts`). */
    api: boolean;
    /** The most frequent cadence the plan may schedule. Slower ones are allowed too. */
    cadence: Cadence;
    /** Days of run history kept; older runs are deleted by a cron. */
    historyDays: number;
    /** Recording the results of the guided accessibility tests by hand (not the "check now" starts, which are `manualChecksPerMonth`). */
    guidedManualTests: boolean;
    /** The draft of the accessibility information, built from the check results and the manual results. */
    statementDraft: boolean;
    /** "Check now" starts per calendar month (UTC). */
    manualChecksPerMonth: number;
    /** Pages one check reads from the site's page list besides the ones it always reads (start page, navigation, legal and pinned pages). A check reads `MAX_PAGES_PER_CHECK` pages in all at most, so a plan whose number reaches it counts the fixed pages in. */
    pagesPerCheck: number;
    /** Same-origin pages per site that are always checked besides the engine's sample. */
    pinnedPagesPerSite: number;
    /**
     * The export of a stored run as JSON and CSV, and of the findings of the organisation as CSV (every plan has it). It is not the HTTP API:
     * a CSV over HTTP needs `api`. The PDF is the browser's print view and needs no plan.
     */
    reportExport: boolean;
    /** A test account's login for a site, so the check reads the pages behind it (`lunora/site-logins.ts`). */
    siteLogin: boolean;
    /** Verified sites. */
    sites: number;
    /** Organisation name and logo on the report, signed share links. */
    whiteLabel: boolean;
}

interface CatalogPlan {
    /** Marketing copy for the pricing table. One line. */
    blurb: string;
    /** ISO 4217. */
    currency: string;
    /** Named capabilities this plan unlocks. */
    features: ReadonlyArray<string>;
    /** Stable id; also what `saas_organizations.plan` stores (`free` for a new organisation). */
    id: string;
    limits: PlanLimits;
    name: string;
    /** Provider product id for checkout. Absent on the free plan: there is nothing to buy. */
    priceId?: string;
    /** Minor units (cents). `0` renders as "Free". */
    priceMinor: number;
    /** Maximum members. Enforced by better-auth's `membershipLimit` against the active subscription. */
    seats: number;
}

/**
 * Free, Pro, Agency. Prices are placeholders inside the owner's range
 * (decision 15) until the Creem products exist.
 */
export const PLANS: ReadonlyArray<CatalogPlan> = [
    {
        blurb: "One site, checked every month",
        currency: "EUR",
        features: [],
        id: "free",
        limits: { a11yPages: 10, a11yPagesPerRun: 0, alerts: false, api: false, cadence: "monthly", guidedManualTests: false, historyDays: 30, manualChecksPerMonth: 3, pagesPerCheck: 20, pinnedPagesPerSite: 1, reportExport: true, siteLogin: false, sites: 1, statementDraft: false, whiteLabel: false },
        name: "Free",
        priceMinor: 0,
        seats: 1,
    },
    {
        blurb: "Your own sites, weekly, with alerts",
        currency: "EUR",
        features: ["alerts", "export"],
        id: "pro",
        limits: { a11yPages: 100, a11yPagesPerRun: 30, alerts: true, api: true, cadence: "weekly", guidedManualTests: true, historyDays: 365, manualChecksPerMonth: 30, pagesPerCheck: 60, pinnedPagesPerSite: 5, reportExport: true, siteLogin: false, sites: 3, statementDraft: true, whiteLabel: false },
        name: "Pro",
        priceId: "prod_pro",
        priceMinor: 2400,
        seats: 5,
    },
    {
        blurb: "An agency's client sites, daily, white-label",
        currency: "EUR",
        features: ["alerts", "export", "white-label"],
        id: "agency",
        limits: { a11yPages: 500, a11yPagesPerRun: 90, alerts: true, api: true, cadence: "daily", guidedManualTests: true, historyDays: 730, manualChecksPerMonth: 300, pagesPerCheck: 150, pinnedPagesPerSite: 20, reportExport: true, siteLogin: true, sites: 25, statementDraft: true, whiteLabel: true },
        name: "Agency",
        priceId: "prod_agency",
        priceMinor: 6400,
        seats: 15,
    },
];

const FREE = PLANS[0] as CatalogPlan;

/** The most sites any plan allows: the most an organisation can hold, since `sites.create` counts paused sites too. */
export const MAX_SITES = Math.max(...PLANS.map((plan) => plan.limits.sites));

/** The plan for an id; an unknown id (a plan since removed) is treated as Free, never as unlimited. */
export const planById = (id: string | undefined): CatalogPlan => PLANS.find((plan) => plan.id === id) ?? FREE;

/**
 * What a plan lets the accessibility rotation hold and read, beyond the sample: `size` pages in a site's record, of which one check reads
 * `perRun`, never more than the record holds.
 */
export const a11yRotationOf = (limits: PlanLimits): { perRun: number; size: number } => {
    const size = Math.max(0, limits.a11yPages - A11Y_SAMPLE_PAGES);

    return { perRun: Math.min(Math.max(0, limits.a11yPagesPerRun), size), size };
};

/** Whether `cadence` is no more frequent than the plan's fastest. */
export const cadenceAllowed = (limits: PlanLimits, cadence: Cadence): boolean => CADENCES.indexOf(cadence) <= CADENCES.indexOf(limits.cadence);

/**
 * Plan catalog → the payment entitlements `createPayment` resolves `check` against.
 * Only priced plans appear: a plan without a `priceId` cannot be matched to a
 * subscription, so it grants nothing. The monthly check allowance is the ledger's `checks` limit.
 */
export const entitlementsFromPlans = (
    plans: ReadonlyArray<CatalogPlan>,
): { plans: Record<string, { features: ReadonlyArray<string>; limits: Record<string, number>; priceIds: ReadonlyArray<string> }> } => ({
    plans: Object.fromEntries(
        plans.flatMap((plan) =>
            plan.priceId === undefined
                ? []
                : [[plan.id, { features: plan.features, limits: { [CHECKS]: plan.limits.manualChecksPerMonth, seats: plan.seats }, priceIds: [plan.priceId] }]],
        ),
    ),
});
