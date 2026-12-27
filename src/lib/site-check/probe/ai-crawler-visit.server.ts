import { robotsAllows } from "@/lib/site-check/discover/robots";
import type { FetchOptions, Outcome } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";
import { hostLedger } from "@/lib/site-check/host-ledger";
import type { CrawlerVisitOutcome, HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { VISITED_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import { verifiedSiteOf } from "@/lib/site-check/probe/exposed-files.server";
import { isChallengeResponse } from "@/lib/site-check/scan/refusal";

/**
 * The visit under AI crawlers' names, in a check of a verified domain only (never the free check, never a check that follows robots.txt): how the start page answers a request that carries the user
 * agent OAI-SearchBot or PerplexityBot, each as its operator documents it (`data/ai-crawlers.ts`). The operators tell site owners to let their crawler in by name and by address, so a site that is
 * protected well turns this visit away, and the result is information and never a finding.
 *
 * The requests, one at a time and in this order, each a GET of the start page without a redirect followed and without the check header (`RequestInit.visit`): a control with the check's own user agent;
 * when it answers 200, one request for each crawler whose robots.txt group does not close the page; when one of them was turned away, the control once more. At most four. A crawler is turned
 * away when it got 401, 403, 429, 503 or a challenge page while both controls answered 200; let in when it got 200; anything else, a redirect included, a control that did not answer 200
 * and a request that did not finish are "could not be judged". Because the control must answer 200 and the crawler is not followed anywhere, a redirect is never a "let in".
 *
 * The visit is the last request of the check and takes only the time `until` leaves, never raising the limits of the check; a request is not started with less than `MIN_REQUEST_MS` left. A request of it
 * never stops the check's ledger (`RequestInit.visit`), but the ledger is read first: a site that asked the check to leave it alone is not visited. The answer of a request is judged and dropped on the spot.
 */

/** The longest one request of the visit may take, and the least time that must be left to start one. */
const VISIT_REQUEST_MS = 3000;
const MIN_REQUEST_MS = 1000;
/** What is read of an answer: enough for the page of a challenge, which `isChallengeResponse` recognises by its title and its short text. */
const VISIT_BODY_BYTES = 32 * 1024;
/** The answers that say the site turned the request away. */
const REFUSALS: ReadonlySet<number> = new Set([401, 403, 429, 503]);

/** Why no request was made at all: nothing is stored of such a visit. */
type VisitNotMade = "deadline" | "ledger" | "robots" | "start-page" | "unreadable-robots";

type VisitRun = { outcomes: { crawler: string; outcome: CrawlerVisitOutcome }[] } | { reason: VisitNotMade };

interface VisitOptions {
    fetch?: FetchOptions | undefined;
    /** The instant in milliseconds by which the visit must be done. */
    until: number;
}

type Answer = "refused" | "ok" | "other" | "unfinished";

/** What an answer says: 200 that is no challenge page, a refusal (a refusing status or a challenge page), any other answer, or none. */
const answerOf = (outcome: Outcome): Answer => {
    if ("incomplete" in outcome) {
        return "unfinished";
    }

    const page: PageResponse = outcome.page as PageResponse;

    if (REFUSALS.has(page.status) || isChallengeResponse(page)) {
        return "refused";
    }

    return page.status === 200 ? "ok" : "other";
};

/** The reasons a request that did not finish was never sent: the guard or the ledger turned it away before the connection. */
const NOT_SENT = new Set(["blocked", "other-site", "page-not-read", "rate-limited", "redirects"]);

const robotsOf = (scan: HttpScan, startUrl: string): ((token: string) => boolean) | VisitNotMade => {
    const { robots } = scan;

    if (robots === undefined) {
        return "unreadable-robots";
    }

    if (!("body" in robots)) {
        return robots.kind === "open" ? () => true : "unreadable-robots";
    }

    const { pathname, search } = new URL(startUrl);
    const { body } = robots;

    // The start page's own path as well as `/`: a file that closes the path the start page landed on closes it. Every rule counts (`isUncapped`): a rule past the usual cap must not let the visit through.
    return (token) => {
        const allows = robotsAllows(body, token, { isUncapped: true });

        return allows("/") && allows(`${pathname}${search}`);
    };
};

/**
 * Makes the visit for a scan of a verified site, or says why it is not made. Never throws.
 */
const visitCrawlers = async (scan: HttpScan, { fetch, until }: VisitOptions): Promise<VisitRun> => {
    const site = verifiedSiteOf(scan);

    if ("reason" in site) {
        return { reason: "start-page" };
    }

    const allows = robotsOf(scan, site.startUrl);

    if (typeof allows === "string") {
        return { reason: allows };
    }

    if (hostLedger()?.stopped(site.startUrl) !== undefined) {
        return { reason: "ledger" };
    }

    const asked = VISITED_CRAWLERS.filter((crawler) => allows(crawler.token));

    if (asked.length === 0) {
        return { reason: "robots" };
    }

    const left = until - Date.now();

    if (left < MIN_REQUEST_MS) {
        return { reason: "deadline" };
    }

    const fetcher = createFetcher({
        ...fetch,
        concurrency: 1,
        concurrencyPerHost: 1,
        deadlineMs: left,
        maxBodyBytes: VISIT_BODY_BYTES,
        requestTimeoutMs: VISIT_REQUEST_MS,
    });
    const outcomes = new Map<string, CrawlerVisitOutcome>(
        VISITED_CRAWLERS.map((crawler) => [crawler.token, asked.includes(crawler) ? "unjudged" : "not-asked"]),
    );
    const result = (): VisitRun => ({
        outcomes: VISITED_CRAWLERS.map((crawler) => ({ crawler: crawler.token, outcome: outcomes.get(crawler.token) ?? "unjudged" })),
    });

    /** One request, or undefined when too little time is left to start it. */
    const ask = async (userAgent?: string): Promise<Outcome | undefined> =>
        until - Date.now() < MIN_REQUEST_MS
            ? undefined
            : fetcher.get(site.startUrl, "probe", { noRedirect: true, visit: userAgent === undefined ? {} : { userAgent } });

    try {
        const control = await ask();

        if (control === undefined) {
            return { reason: "deadline" };
        }

        if ("incomplete" in control && NOT_SENT.has(control.incomplete.reason)) {
            return { reason: control.incomplete.reason === "blocked" ? "start-page" : "ledger" };
        }

        // Every outcome stays "could not be judged" unless the control got through and the crawler's request says more.
        if (answerOf(control) === "ok") {
            for (const crawler of asked) {
                // eslint-disable-next-line no-await-in-loop -- one request at a time
                const answer = await ask(crawler.visit.userAgent);

                if (answer === undefined) {
                    break;
                }

                const verdict = answerOf(answer);

                outcomes.set(crawler.token, verdict === "ok" ? "let-in" : verdict === "refused" ? "turned-away" : "unjudged");
            }

            // A refusal means something only when the control gets through again: a site that turns every request away at that moment says nothing about the crawler's name.
            if ([...outcomes.values()].includes("turned-away")) {
                const again = await ask();

                if (again === undefined || answerOf(again) !== "ok") {
                    for (const [token, outcome] of outcomes) {
                        if (outcome === "turned-away") {
                            outcomes.set(token, "unjudged");
                        }
                    }
                }
            }
        }

        return result();
    } catch {
        return result();
    } finally {
        fetcher.dispose();
    }
};

export type { VisitNotMade, VisitOptions, VisitRun };
export { MIN_REQUEST_MS, VISIT_REQUEST_MS, visitCrawlers };
