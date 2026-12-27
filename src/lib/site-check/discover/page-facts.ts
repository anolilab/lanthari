import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import { isHtml, linkHref, metaContent, parsedBody } from "@/lib/site-check/scan/html";
import { pageLines } from "@/lib/site-check/scan/page-text";
import { isChallengeResponse } from "@/lib/site-check/scan/refusal";
import { isReadPage, urlKey } from "@/lib/site-check/scan/scan";
import { matchHost, vendorRegistry } from "@/lib/site-check/vendors/registry";

/**
 * What a check knows of the pages it read, for the service to compare with the check before: a page's status, title, robots
 * directives, canonical address and tracking vendors, and the text of the privacy policy and the imprint. Facts only, nothing
 * measured goes into a finding, so no rule's output changes.
 *
 * A fact about a page's content is sent only for a page the check could judge: answered with 200, is HTML, was read whole and is not a
 * bot-challenge page. A page that answered another way carries its status alone, and a page that was not read is not listed at all, so
 * the service keeps what it had: a cut page must never read as a removed title or a removed script. A page the checker was held back
 * from (a bot-challenge page of any status, a 429) is not listed either: a site that turns on bot protection has not changed its pages.
 *
 * `PAGE_FACTS_VERSION` names how the facts are made. Bump it when the extraction changes (the text normaliser, the vendor roles); the
 * service then takes the new facts as a fresh baseline and raises no alert for the difference.
 */
const PAGE_FACTS_VERSION = 1;

const MAX_TITLE = 300;
const MAX_ADDRESS = 2048;
const MAX_PAGES = 400;
const LIST_SEPARATOR = /[\s,]+/;

/** The vendors whose scripts measure or advertise: what a site owner expects to be on a page and notices missing. */
const TRACKING_ROLES = new Set(["advertising", "analytics", "social"]);
const TRACKING_VENDORS = vendorRegistry.filter((entry) => TRACKING_ROLES.has(entry.role));

interface PageFact {
    /** The address the page was resolved to when it was asked for, after `https` and `www.` as the check wrote it. */
    canonical?: string | undefined;
    /** The directives of the robots meta tag, the googlebot meta tag and the `X-Robots-Tag` header, lower case, sorted, joined by a comma. Empty: none. */
    robots?: string | undefined;
    status: number;
    title?: string | undefined;
    /** The address the page was asked for (the service keeps pages by it). */
    url: string;
    /** The names of the tracking vendors the page loads a file from, sorted. */
    vendors?: string[] | undefined;
}

interface LegalText {
    kind: "imprint" | "privacy";
    lines: string[];
    /** The page's text was longer than the limit; the lines are what fit. */
    truncated: boolean;
    url: string;
}

interface PageFacts {
    pages: PageFact[];
    texts: LegalText[];
    version: number;
}

const byName = (left: string, right: string): number => left.localeCompare(right, "en");

/** An answer that says something about the checker, not about the page: a bot-challenge page, whatever its status, or a rate limit (429). */
const isHeldBack = (page: PageResponse): boolean => page.status === 429 || isChallengeResponse(page);

/** A page whose content says something about the site: HTML, answered 200, read whole, not a bot-challenge page. */
const isJudged = (page: PageResponse): boolean =>
    page.status === 200 && isHtml(page) && page.truncated !== true && !parsedBody(page).isCut && !isHeldBack(page);

const robotsOf = (page: PageResponse): string => {
    const parsed = parsedBody(page);
    const values = [page.headers["x-robots-tag"] ?? "", metaContent(parsed, "robots") ?? "", metaContent(parsed, "googlebot") ?? ""];

    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    return [...new Set(values.flatMap((value) => value.toLowerCase().split(LIST_SEPARATOR)).filter((token) => token !== ""))].sort(byName).join(",");
};

const canonicalOf = (page: PageResponse): string => {
    const href = (linkHref(parsedBody(page), "canonical") ?? "").trim();

    if (href === "" || !URL.canParse(href, page.finalUrl)) {
        return "";
    }

    const url = new URL(href, page.finalUrl);

    url.hash = "";

    return url.href.slice(0, MAX_ADDRESS);
};

const vendorsOf = (page: PageResponse): string[] => {
    const parsed = parsedBody(page);
    const found = new Set<string>();

    for (const address of [...parsed.resources, ...parsed.subresources.map((entry) => entry.url)]) {
        if (!URL.canParse(address, page.finalUrl)) {
            continue;
        }

        const vendor = matchHost(TRACKING_VENDORS, new URL(address, page.finalUrl).hostname)?.vendor;

        if (vendor !== undefined) {
            found.add(vendor);
        }
    }

    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    return [...found].sort(byName);
};

const factOf = (page: PageResponse): PageFact => {
    if (!isJudged(page)) {
        return { status: page.status, url: page.url.slice(0, MAX_ADDRESS) };
    }

    return {
        canonical: canonicalOf(page),
        robots: robotsOf(page),
        status: page.status,
        title: (parsedBody(page).title ?? "").slice(0, MAX_TITLE),
        url: page.url.slice(0, MAX_ADDRESS),
        vendors: vendorsOf(page),
    };
};

/** The privacy policy and the imprint the scan found and read whole; a kind whose page was not read is not listed. */
const legalTextsOf = (scan: HttpScan): LegalText[] =>
    findLegalPages(scan).flatMap((legal): LegalText[] => {
        if ((legal.kind !== "imprint" && legal.kind !== "privacy") || legal.page === undefined || !isJudged(legal.page)) {
            return [];
        }

        const { isCut, lines } = pageLines(legal.page.body);

        return lines.length === 0 ? [] : [{ kind: legal.kind, lines, truncated: isCut, url: legal.page.url.slice(0, MAX_ADDRESS) }];
    });

/** The facts of the pages this scan read. Only a scan with a page list (a service run) makes them. */
const pageFactsOf = (scan: HttpScan): PageFacts | undefined => {
    if (scan.inventory === undefined) {
        return undefined;
    }

    // A page asked for under two roles, or two links that end on one page, is one page.
    const seen = new Set<string>();
    const pages = scan.pages
        .filter((page) => isReadPage(page) && !isHeldBack(page))
        .filter((page) => {
            const key = urlKey(page.url) ?? page.url;

            if (seen.has(key)) {
                return false;
            }

            seen.add(key);

            return true;
        })
        .slice(0, MAX_PAGES)
        .map((page) => factOf(page));

    return { pages, texts: legalTextsOf(scan), version: PAGE_FACTS_VERSION };
};

export type { LegalText, PageFact, PageFacts };
export { PAGE_FACTS_VERSION, pageFactsOf };
