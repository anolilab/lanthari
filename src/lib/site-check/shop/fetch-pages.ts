import { isAllowedUrl } from "@/lib/site-check/discover/robots";
import { createRobotsBook } from "@/lib/site-check/discover/robots-gate.server";
import type { FetchOptions } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";
import type { HttpScan, IncompleteRequest, PageResponse } from "@/lib/site-check/http-types";
import { shopPageTargets } from "@/lib/site-check/shop/targets";

/**
 * Reads the extra pages the shop rules need (withdrawal, shipping and terms pages, a few product pages) and adds them to
 * the scan. This module reaches the network, so no rule, registry, fixture or type module imports it: only the code that
 * runs a check on the server does. The guard, the redirect limit, the body cap and the deadline are those of the shared
 * fetcher. At most `MAX_EXTRA_PAGES` pages are requested, all of the same site, all with GET, none that change state.
 */

/**
 * The scan with the extra pages added as navigation pages, and the requests that did not finish added to `incomplete`. With a test of the site's robots.txt
 * (a check that follows it), a page it closes is not requested: it is added to `incomplete` as not read, so the rules that needed it say they could not test.
 */
const loadShopPages = async (scan: HttpScan, options: FetchOptions = {}, isPathAllowed?: (pathWithQuery: string) => boolean): Promise<HttpScan> => {
    const wanted = shopPageTargets(scan);
    const targets = isPathAllowed === undefined ? wanted : wanted.filter((url) => isAllowedUrl(isPathAllowed, url));
    const closed: IncompleteRequest[] = wanted.filter((url) => !targets.includes(url)).map((url) => ({ reason: "page-not-read", role: "legal", url }));

    if (targets.length === 0) {
        return closed.length === 0 ? scan : { ...scan, incomplete: [...(scan.incomplete ?? []), ...closed] };
    }

    const fetcher = createFetcher(options);
    // A redirect of a page leads to an address of its own host, whose robots.txt decides it before it is asked for.
    const book = isPathAllowed === undefined ? undefined : createRobotsBook(fetcher);

    try {
        const outcomes = await Promise.all(
            targets.map(async (url) => fetcher.get(url, "navigation", book === undefined ? {} : { isRedirectAllowed: book.allows })),
        );
        const pages: PageResponse[] = [];
        const incomplete: IncompleteRequest[] = [...closed];

        for (const outcome of outcomes) {
            if ("page" in outcome) {
                pages.push(outcome.page);
            } else {
                // A page a redirect led to a closed address was not read: the rules that needed it say they could not test (as for a page the file closes), whatever list it came from.
                incomplete.push(outcome.incomplete.reason === "page-not-read" ? { ...outcome.incomplete, role: "legal" } : outcome.incomplete);
            }
        }

        return { ...scan, incomplete: [...(scan.incomplete ?? []), ...incomplete], pages: [...scan.pages, ...pages] };
    } finally {
        fetcher.dispose();
    }
};

export default loadShopPages;
