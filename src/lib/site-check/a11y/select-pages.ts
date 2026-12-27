import type { A11yPageRole } from "@/lib/site-check/a11y/types";
import type { ScanProfile } from "@/lib/site-check/fetch.server";
import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import type { LegalPageKind } from "@/lib/site-check/legal/pages";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { hostWithoutWwwOfUrl, isOnSite, startPage, urlKey } from "@/lib/site-check/scan/scan";

/**
 * Picks the pages an accessibility run looks at, after the sample the market-surveillance authority draws (BFSG
 * Anlage 1 Nr. 2 b): the start page, the legal pages and the accessibility information, the contact page, one page that
 * is laid out differently, and one linked document. It reads the pages the HTTP scan fetched and starts nothing, so it
 * is the same list every time for the same scan, and at most `MAX_PAGES` long. Login, sitemap, help and search pages are
 * not picked in this version: finding them from links is not reliable enough to name them.
 */

interface SelectedPage {
    role: A11yPageRole;
    url: string;
}

const MAX_PAGES = 10;

/** Pages of the largest sections the page loader reads for this selection, besides the start page, the navigation and the legal pages. */
const SECTION_PAGE_BUDGET = 10;

/**
 * What the page loader reads for this selection and nothing else: the start page, the navigation and the sitemap files the
 * pages are picked from, and the accessibility and terms pages the accessibility information is read from. The accessibility
 * statement is never left out for the other legal pages. No host variant probes, no sitemap status checks, no WordPress user list.
 */
const PAGE_SELECTION_SCAN: ScanProfile = {
    hostProbes: false,
    legalKinds: new Set<LegalPageKind>(["accessibility", "terms"]),
    // One page of each section of the site, the largest sections first, besides the pages above: the choice of a differently laid out page.
    sample: { budget: SECTION_PAGE_BUDGET, onlySections: true },
    siteProbes: false,
    sitemapStatusChecks: 0,
    wordpressUsers: false,
};

const CONTACT_WORDS = /kontakt|contact/i;
const PDF_PATH = /\.pdf$/i;
const STRUCTURE: ReadonlyArray<readonly [string, RegExp]> = ["header", "nav", "main", "aside", "footer", "form", "table", "article", "video", "iframe"].map(
    (name) => [name, new RegExp(String.raw`<${name}[\s>]`, "i")] as const,
);

/** The structural elements a page uses, in a fixed order, as one string. Two pages with different strings are laid out differently. */
const layoutOf = (page: PageResponse): string =>
    STRUCTURE.filter(([, pattern]) => pattern.test(page.body))
        .map(([name]) => name)
        .join(",");

const rank = (anchor: { isInFooter: boolean; isInHeader: boolean; isInNav: boolean }): number => {
    if (anchor.isInFooter) {
        return 0;
    }

    if (anchor.isInNav) {
        return 1;
    }

    return anchor.isInHeader ? 2 : 3;
};

interface Link {
    rank: number;
    text: string;
    url: URL;
}

/** Every on-site http(s) link of every page, in page order, with the rank of the place it stands in. */
const linksOf = (scan: HttpScan, site: string): Link[] =>
    scan.pages.flatMap((source) =>
        parsedBody(source).anchors.flatMap((anchor): Link[] => {
            if (!URL.canParse(anchor.href, source.finalUrl)) {
                return [];
            }

            const url = new URL(anchor.href, source.finalUrl);

            url.hash = "";

            return url.protocol.startsWith("http") && isOnSite(url.href, site) ? [{ rank: rank(anchor), text: anchor.text, url }] : [];
        }),
    );

/** The first link of the lowest rank, among those a test accepts and a page that is already picked has not taken. */
const bestLink = (links: ReadonlyArray<Link>, isAccepted: (link: Link) => boolean, taken: ReadonlySet<string>): Link | undefined =>
    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy. The sort is stable.
    links.filter((link) => isAccepted(link) && !taken.has(urlKey(link.url.href) ?? link.url.href)).sort((a, b) => a.rank - b.rank)[0];

const selectPages = (scan: HttpScan, max = MAX_PAGES): SelectedPage[] => {
    const start = startPage(scan);

    if (start === undefined) {
        return [];
    }

    const site = hostWithoutWwwOfUrl(start.finalUrl);
    const picked: SelectedPage[] = [];
    const taken = new Set<string>();
    const add = (url: string, role: A11yPageRole): void => {
        const key = urlKey(url) ?? url;

        if (!taken.has(key)) {
            taken.add(key);
            picked.push({ role, url });
        }
    };

    add(start.finalUrl, "start");

    for (const legal of findLegalPages(scan)) {
        add(legal.url, legal.kind === "accessibility" ? "accessibility-information" : "legal");
    }

    const links = linksOf(scan, site);
    const contact = bestLink(links, (link) => CONTACT_WORDS.test(link.text) || CONTACT_WORDS.test(link.url.pathname), taken);

    if (contact) {
        add(contact.url.href, "contact");
    }

    const startLayout = layoutOf(start);
    // A page of a section of the site (the largest sections first, as the loader read them) before a navigation page.
    const other = [
        ...scan.pages.filter((page) => page.role === "sample"),
        ...scan.pages.filter((page) => page.role === "navigation" || page.role === undefined),
    ].find(
        (page) =>
            page.status === 200 &&
            isHtml(page) &&
            page.body !== "" &&
            isOnSite(page.finalUrl, site) &&
            !taken.has(urlKey(page.finalUrl) ?? page.finalUrl) &&
            layoutOf(page) !== startLayout,
    );

    if (other) {
        add(other.finalUrl, "layout");
    }

    const document = bestLink(links, (link) => PDF_PATH.test(link.url.pathname), taken);

    if (document) {
        add(document.url.href, "document");
    }

    return picked.slice(0, max);
};

export type { SelectedPage };
export { MAX_PAGES, PAGE_SELECTION_SCAN, selectPages };
