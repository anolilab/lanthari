import type { HttpScan } from "@/lib/site-check/http-types";
import { hostWithoutWwwOfUrl, isOnSite, startPage, urlKey } from "@/lib/site-check/scan/scan";
import { PRODUCT_PATH, STATE_CHANGING } from "@/lib/site-check/shop/patterns";
import { resolveLegalPages, shopSiteOf } from "@/lib/site-check/shop/site";

/**
 * The extra pages the shop rules want to read, decided from what the scan already holds: the withdrawal, shipping and
 * terms pages whose links were seen but not read, and a few product pages. A pure function, so it is tested without a
 * network; `fetch-pages.ts` requests what it names.
 */

/** Pages the loader reads beyond the scan, in all. */
const MAX_EXTRA_PAGES = 8;
const MAX_PRODUCT_PAGES = 3;

const LEGAL_KINDS = new Set(["shipping", "terms", "withdrawal"]);

const withoutHash = (url: string): string => url.split("#", 1)[0] ?? url;

const shopPageTargets = (scan: HttpScan): string[] => {
    const site = hostWithoutWwwOfUrl(startPage(scan)?.finalUrl ?? scan.origin);
    const known = new Set(scan.pages.flatMap((page) => [urlKey(page.url), urlKey(page.finalUrl)]));
    const isNew = (url: string): boolean => !known.has(urlKey(url));

    const legal = resolveLegalPages(scan)
        .filter((page) => LEGAL_KINDS.has(page.kind) && page.page === undefined)
        .map((page) => page.url);

    const { views } = shopSiteOf(scan);
    const products = views
        .flatMap((view) =>
            view.parsed.anchors.flatMap((anchor) => {
                if (!URL.canParse(anchor.href, view.page.finalUrl)) {
                    return [];
                }

                const url = new URL(anchor.href, view.page.finalUrl);
                const isProductLink = url.protocol.startsWith("http") && isOnSite(url.href, site) && PRODUCT_PATH.test(url.pathname.toLowerCase());

                return isProductLink && !STATE_CHANGING.test(`${url.pathname}${url.search}`.toLowerCase()) ? [withoutHash(url.href)] : [];
            }),
        )
        .filter((url) => isNew(url));

    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- Iterator#toArray is not in this project's TypeScript lib
    const unique = (urls: string[]): string[] => [...new Map(urls.map((url) => [urlKey(url) ?? url, url])).values()];
    const legalUrls = unique(legal);
    const taken = new Set(legalUrls.map((url) => urlKey(url)));
    const productUrls = unique(products)
        .filter((url) => !taken.has(urlKey(url)))
        .slice(0, MAX_PRODUCT_PAGES);

    return [...legalUrls, ...productUrls].slice(0, MAX_EXTRA_PAGES);
};

export { MAX_EXTRA_PAGES, MAX_PRODUCT_PAGES, shopPageTargets };
