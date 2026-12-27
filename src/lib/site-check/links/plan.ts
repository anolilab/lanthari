import type { PageResponse } from "@/lib/site-check/http-types";
import { LINK_BUDGET } from "@/lib/site-check/links/limits";
import { parsedBody } from "@/lib/site-check/scan/html";
import { hostWithoutWww, isFixedPage, isOnSite } from "@/lib/site-check/scan/scan";

/**
 * Which addresses the link check asks for, within a fixed budget: first the window the service sends (the links it knows that were
 * never asked or were asked longest ago, so that the checks go through all of them in turn), then the targets of the links of the pages
 * a scan read that the service does not know yet, the pages every check reads first and then the sample, in link order. A scan without
 * a window asks only for the second kind. The choice depends on the pages and the window and on nothing else, so the same input gives
 * the same addresses.
 */

/** What one page links to. */
interface PageLinks {
    /** The `finalUrl` of the page. */
    page: string;
    /** Every address of its links, each once, in document order, whether the budget has room for it or not. */
    targets: string[];
}

interface LinkPlan {
    /** The chosen addresses: the ones on the site first, then the others, each group in the order of the window and then of the pages. */
    addresses: { isInternal: boolean; url: string }[];
    /** Distinct addresses the budget left out. */
    notAsked: number;
    pages: PageLinks[];
}

/** The address a link points to, or undefined when it is not one to check: no value, a fragment of the same page, another scheme. The fragment is dropped. */
const targetOf = (href: string, base: string): string | undefined => {
    if (href === "" || href.startsWith("#") || !URL.canParse(href, base)) {
        return undefined;
    }

    const url = new URL(href, base);

    if (url.protocol !== "http:" && url.protocol !== "https:") {
        return undefined;
    }

    url.hash = "";

    return url.href;
};

const WEB_SCHEME = /^https?:/i;

/** The pages every check reads first, then the sample, so the choice changes only when the pages that are always read change. */
const inReadingOrder = (pages: ReadonlyArray<PageResponse>): PageResponse[] => [
    ...pages.filter((page) => isFixedPage(page)),
    ...pages.filter((page) => !isFixedPage(page)),
];

/** What the plan reads of the service's rotation: the window to ask first, and the addresses it already knows. */
interface PlanRotation {
    known: ReadonlyArray<{ url: string }>;
    window: ReadonlyArray<string>;
}

/**
 * The links of `pages` (the pages a scan could judge) and the addresses to ask for them. `site` is the site of the start page as
 * `hostWithoutWww` names it: an address on it is asked within the first budget, every other within the second and, for one host, the third.
 */
const planLinks = (pages: ReadonlyArray<PageResponse>, site: string, rotation?: PlanRotation): LinkPlan => {
    const chosen = new Map<string, boolean>();
    const left = new Set<string>();
    const perHost = new Map<string, number>();
    let internal = 0;
    let external = 0;

    const take = (url: string): void => {
        if (chosen.has(url) || left.has(url)) {
            return;
        }

        const isInternal = isOnSite(url, site);
        // `www.h` and `h` are one host: the cap counts them together, as the requests to them are.
        const hostname = hostWithoutWww(new URL(url).hostname);
        const hostCount = perHost.get(hostname) ?? 0;
        const isRoom = isInternal ? internal < LINK_BUDGET.internal : external < LINK_BUDGET.external && hostCount < LINK_BUDGET.externalPerHost - 1;

        if (!isRoom) {
            left.add(url);

            return;
        }

        if (isInternal) {
            internal += 1;
        } else {
            external += 1;
            perHost.set(hostname, hostCount + 1);
        }

        chosen.set(url, isInternal);
    };

    const linked = inReadingOrder(pages).map((page): PageLinks => {
        return {
            page: page.finalUrl,
            targets: [
                ...new Set(
                    parsedBody(page)
                        .anchors.map((anchor) => targetOf(anchor.href, page.finalUrl))
                        .filter((url): url is string => url !== undefined),
                ),
            ],
        };
    });
    const window = (rotation?.window ?? []).filter((url) => URL.canParse(url) && WEB_SCHEME.test(url));
    // An address is known by its own spelling (scheme and host as written): another spelling is another address, and may answer differently.
    const known = new Set([...(rotation?.known ?? []).map((entry) => entry.url), ...window]);

    for (const url of window) {
        take(url);
    }

    const found = linked.flatMap((entry) => entry.targets);

    for (const url of found) {
        if (!known.has(url)) {
            take(url);
        }
    }

    const addresses = [...chosen].map(([url, isInternal]) => {
        return { isInternal, url };
    });

    return {
        addresses: [...addresses.filter((entry) => entry.isInternal), ...addresses.filter((entry) => !entry.isInternal)],
        notAsked: left.size,
        pages: linked,
    };
};

export type { PageLinks };
export default planLinks;
