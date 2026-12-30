/* eslint-disable unicorn/no-array-sort, unicorn/prefer-iterator-to-array -- the lib target has no toSorted or Iterator#toArray; the array sorted here is a copy */
import { isAllowedUrl } from "@/lib/site-check/discover/robots";
import { foldCrowdedSections, sectionOf } from "@/lib/site-check/discover/sections";
import type { PageAddress } from "@/lib/site-check/discover/sitemaps";
import type { Inventory, InventoryEntry, PageResponse } from "@/lib/site-check/http-types";
import { isReadPage, urlKey } from "@/lib/site-check/scan/scan";
import { NOT_A_PAGE } from "@/lib/site-check/scan/sitemap";

/**
 * The page list of a site: every page address the check knows of, with its section. It is built from a sitemap or from the
 * links the check followed, never holds an address twice (the same page with or without `www.`, a trailing slash or a
 * fragment is one), and never holds a file that is not a page or a page the site's robots.txt does not allow.
 */

/** The most addresses one site's list holds. Beyond it the list says it is cut. */
const MAX_INVENTORY_URLS = 10_000;

/** A `lastmod` is kept only to order pages, so a longer text than any date is cut. */
const MAX_LASTMOD_LENGTH = 40;

const entryOf = (url: string, lastmod: string | undefined): InventoryEntry => {
    return { lastmod: lastmod === undefined ? undefined : lastmod.slice(0, MAX_LASTMOD_LENGTH), section: sectionOf(url), url };
};

/** The entries with the sections that crowd one first segment folded (`foldCrowdedSections`), and the function that folds a section the same way. */
const foldedSections = (entries: ReadonlyArray<InventoryEntry>): { entries: InventoryEntry[]; fold: (section: string) => string } => {
    const fold = foldCrowdedSections(entries.map((entry) => entry.section));

    return {
        entries: entries.map((entry) => {
            return { ...entry, section: fold(entry.section) };
        }),
        fold,
    };
};

const withFoldedSections = (entries: ReadonlyArray<InventoryEntry>): InventoryEntry[] => foldedSections(entries).entries;

/** The addresses of a sitemap as page list entries: pages only, allowed by robots.txt, each once. */
const inventoryFromSitemap = (
    addresses: ReadonlyArray<PageAddress>,
    isPathAllowed: (pathWithQuery: string) => boolean,
): { entries: InventoryEntry[]; truncated: boolean } => {
    const seen = new Set<string | undefined>();
    const entries: InventoryEntry[] = [];
    let isTruncated = false;

    for (const { lastmod, url } of addresses) {
        const key = urlKey(url);

        if (seen.has(key) || NOT_A_PAGE.test(new URL(url).pathname) || !isAllowedUrl(isPathAllowed, url)) {
            continue;
        }

        seen.add(key);

        if (entries.length >= MAX_INVENTORY_URLS) {
            isTruncated = true;
        } else {
            entries.push(entryOf(url, lastmod));
        }
    }

    return { entries: withFoldedSections(entries), truncated: isTruncated };
};

/** Code-point order, the same on every machine. */
const byAddress = (a: string, b: string): number => (a === b ? 0 : Number(a > b) * 2 - 1);

/** The pages of the scan that were read as content: those that answered, whatever the status. */
const readPages = (pages: ReadonlyArray<PageResponse>): PageResponse[] => pages.filter((page) => isReadPage(page));

/**
 * The page list as the service stores it: the entries, with the pages this scan read added when the list did not hold them (the
 * start page, the legal pages and the pinned pages need not be in a sitemap), so `read` is always a part of `urls`. `unanswered` are
 * the addresses the scan asked for and got no answer to, or could not use: they count as attempted.
 */
const finalizeInventory = (
    source: Inventory["source"],
    entries: ReadonlyArray<InventoryEntry>,
    isTruncated: boolean,
    pages: ReadonlyArray<PageResponse>,
    unanswered: ReadonlyArray<string> = [],
): Inventory => {
    const byKey = new Map<string | undefined, InventoryEntry>(entries.map((entry) => [urlKey(entry.url), entry]));
    const read: string[] = [];
    let isCut = isTruncated;

    for (const page of readPages(pages)) {
        const key = urlKey(page.url);
        const known = byKey.get(key);

        if (known !== undefined) {
            read.push(known.url);
        } else if (byKey.size < MAX_INVENTORY_URLS) {
            const entry = entryOf(page.url, undefined);

            byKey.set(key, entry);
            read.push(entry.url);
        } else {
            isCut = true;
        }
    }

    // The pages asked for that did not answer, in the list's spelling when it holds them.
    const attempted = [...read, ...unanswered.map((url) => byKey.get(urlKey(url))?.url ?? url)];

    // Sorted, so the list does not follow the order the answers arrived in.
    return {
        attempted: [...new Set(attempted)].sort(byAddress),
        read: [...new Set(read)].sort(byAddress),
        source,
        truncated: isCut,
        urls: withFoldedSections([...byKey.values()]),
    };
};

export { finalizeInventory, foldedSections, inventoryFromSitemap, MAX_INVENTORY_URLS, readPages };
