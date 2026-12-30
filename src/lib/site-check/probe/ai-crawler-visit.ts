import { VISITED_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import { isRecord } from "@/lib/site-check/guards";
import type { CrawlerVisit, CrawlerVisitOutcome } from "@/lib/site-check/http-types";

/**
 * What the service says about the visit under AI crawlers' names (`ai-crawler-visit.server.ts`), read defensively: the engine takes only the crawlers it knows and only the four outcomes, and a
 * value of any other shape is no statement. The input is not trusted beyond what the signature of the request proves; it decides nothing about the site's data, only whether a visit is made and which
 * earlier result a row shows.
 */

const OUTCOMES: ReadonlySet<string> = new Set<CrawlerVisitOutcome>(["let-in", "not-asked", "turned-away", "unjudged"]);
const KNOWN: ReadonlySet<string> = new Set(VISITED_CRAWLERS.map((crawler) => crawler.token));

/** A time in milliseconds since the epoch: a positive whole number a date can hold. */
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000;

/** The outcomes of a visit: each known crawler once (the last statement wins), nothing else. Undefined when none is left. */
const outcomesOf = (value: unknown): CrawlerVisit["outcomes"] | undefined => {
    if (!Array.isArray(value) || value.length > VISITED_CRAWLERS.length * 2) {
        return undefined;
    }

    const byCrawler = new Map<string, CrawlerVisitOutcome>();

    for (const entry of value as unknown[]) {
        if (
            isRecord(entry) &&
            typeof entry["crawler"] === "string" &&
            KNOWN.has(entry["crawler"]) &&
            typeof entry["outcome"] === "string" &&
            OUTCOMES.has(entry["outcome"])
        ) {
            byCrawler.set(entry["crawler"], entry["outcome"] as CrawlerVisitOutcome);
        }
    }

    return byCrawler.size === 0
        ? undefined
        : VISITED_CRAWLERS.filter((crawler) => byCrawler.has(crawler.token)).map((crawler) => ({
              crawler: crawler.token,
              outcome: byCrawler.get(crawler.token) ?? "unjudged",
          }));
};

/** The visit as the service stores it and sends it back (`{ at, outcomes }`), or undefined when it is not one. */
const visitOf = (value: unknown): CrawlerVisit | undefined => {
    if (!isRecord(value) || !isTime(value["at"])) {
        return undefined;
    }

    const outcomes = outcomesOf(value["outcomes"]);

    return outcomes === undefined ? undefined : { at: value["at"], outcomes };
};

/** The request field `crawlerVisit`: `due` is `{ at }`, `last` a stored visit. Undefined when neither is usable. */
const crawlerVisitInputOf = (value: unknown): { due?: { at: number }; last?: CrawlerVisit } | undefined => {
    if (!isRecord(value)) {
        return undefined;
    }

    const due = isRecord(value["due"]) && isTime(value["due"]["at"]) ? { at: value["due"]["at"] } : undefined;
    const last = visitOf(value["last"]);

    return due === undefined && last === undefined ? undefined : { ...(due !== undefined && { due }), ...(last !== undefined && { last }) };
};

export { crawlerVisitInputOf, outcomesOf };
