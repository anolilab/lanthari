/**
 * The visit under AI crawlers' names: how often it is made, what is kept of it and how the engine's answer is read. The service decides, because the engine keeps nothing between checks: a check of a verified
 * site makes the visit when the site's last one is missing or at least 30 days old, and otherwise hands the engine the stored result so the row can show it with its date.
 *
 * Two times are kept apart on the site (`sites.crawlerVisit`). `claimedAt` is when a visit was last asked for: it is written, by one mutation that reads and patches the site, at the moment the visit is
 * requested, before the engine is called. A run that fails after the visit, or a second run that starts while the first still runs, therefore finds a recent claim and does not ask again. `last` is the
 * result (the claim's time and an outcome for each crawler), written only by a check that returns one, so a failed or pending run never erases the result the row still shows. A claim whose check
 * made no visit (an engine from before it, no time left, robots.txt unreadable) is given back, so the site is asked again at the next check; a check that failed keeps its claim.
 *
 * The outcomes are enums and the crawlers' names only: nothing the site sent is kept.
 */

/** The days between two visits of one site. */
const VISIT_INTERVAL_DAYS = 30;
const VISIT_INTERVAL_MS = VISIT_INTERVAL_DAYS * 24 * 60 * 60 * 1000;

/** The version of the terms that describes the visit: it is made only for an organisation that agreed to it or a later one (§ 9 of the terms: a change applies when the owner agrees). */
const VISIT_TERMS_VERSION = "2026-12-23";

/** The crawlers the engine visits as, by their robots.txt token (a test compares this list with the engine's `VISITED_CRAWLERS`). */
const VISITED_TOKENS = ["OAI-SearchBot", "PerplexityBot"] as const;
const VISIT_OUTCOMES = ["let-in", "not-asked", "turned-away", "unjudged"] as const;

type VisitedToken = (typeof VISITED_TOKENS)[number];
type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

interface StoredVisit {
    at: number;
    outcomes: { crawler: VisitedToken; outcome: VisitOutcome }[];
}

/** What the site keeps: when a visit was last asked for, and the last result. */
interface SiteVisit {
    claimedAt: number;
    last?: StoredVisit | undefined;
}

const isToken = (value: unknown): value is VisitedToken => VISITED_TOKENS.some((token) => token === value);
const isOutcome = (value: unknown): value is VisitOutcome => VISIT_OUTCOMES.some((outcome) => outcome === value);

/** Whether a visit is due: none was ever asked for, or the last request was at least 30 days ago. A claim that lies in the future (a clock set back) counts as recent until it is 30 days past. */
const isVisitDue = (visit: Pick<SiteVisit, "claimedAt"> | undefined, now: number): boolean => visit === undefined || now - visit.claimedAt >= VISIT_INTERVAL_MS;

/** The outcomes the engine sent, read defensively: each known crawler once (the last statement wins), only the four outcomes, nothing else. Undefined when no usable statement is left: a missing field means nothing. */
const outcomesOf = (value: unknown): StoredVisit["outcomes"] | undefined => {
    if (!Array.isArray(value) || value.length > VISITED_TOKENS.length * 2) {
        return undefined;
    }

    const byCrawler = new Map<VisitedToken, VisitOutcome>();

    for (const entry of value as unknown[]) {
        const { crawler, outcome } = typeof entry === "object" && entry !== null ? (entry as { crawler?: unknown; outcome?: unknown }) : {};

        if (isToken(crawler) && isOutcome(outcome)) {
            byCrawler.set(crawler, outcome);
        }
    }

    return byCrawler.size === 0 ? undefined : VISITED_TOKENS.filter((token) => byCrawler.has(token)).map((token) => ({ crawler: token, outcome: byCrawler.get(token) ?? "unjudged" }));
};

export type { SiteVisit, StoredVisit, VisitedToken, VisitOutcome };
export { isVisitDue, outcomesOf, VISIT_INTERVAL_DAYS, VISIT_INTERVAL_MS, VISIT_OUTCOMES, VISIT_TERMS_VERSION, VISITED_TOKENS };
