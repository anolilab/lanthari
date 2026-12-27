/* eslint-disable unicorn/prefer-iterator-to-array -- the lib target has no Iterator#toArray */
import { foldedSections, MAX_INVENTORY_URLS } from "@/lib/site-check/discover/inventory";
import { isAllowedUrl } from "@/lib/site-check/discover/robots";
import { sampleOf } from "@/lib/site-check/discover/sample";
import { sectionOf } from "@/lib/site-check/discover/sections";
import type { InventoryEntry, PageResponse } from "@/lib/site-check/http-types";
import { parsedBody } from "@/lib/site-check/scan/html";
import { urlKey } from "@/lib/site-check/scan/scan";
import { pageUrl } from "@/lib/site-check/scan/sitemap";

/**
 * Finds a site's pages by following links, for a site without a usable sitemap. It starts from the pages already read (the
 * start page, the navigation, the legal and pinned pages), reads pages in rounds, and takes the links of every page it
 * reads into its list. Each round reads the pages the sample order picks (one page of each section not yet seen, then the
 * rotation, then the rest in turn), so the first pages read are the ones from which new kinds of page are found. Same site
 * only, no file that is not a page, nothing robots.txt disallows.
 */

/** Pages read in one round: small enough that links found on the first pages shape the next round. */
const ROUND = 16;

interface FollowInput {
    /** The pages that stay to read, at most. */
    budget: number;
    isPathAllowed: (pathWithQuery: string) => boolean;
    /** Read only one page of each section, as `sampleOf` does with `onlySections`. */
    onlySections?: boolean | undefined;
    /** The pages read so far: their links start the list, and they are not read again. */
    pages: ReadonlyArray<PageResponse>;
    /** Reads these addresses, in order, and returns each page or undefined when it got no answer. */
    read: (urls: string[]) => Promise<(PageResponse | undefined)[]>;
    rotation?: ReadonlyArray<string> | undefined;
    site: string;
}

interface Followed {
    entries: InventoryEntry[];
    /** Chosen pages that got no answer. */
    notReached: string[];
    truncated: boolean;
}

/** The pages known so far, those read and the sections they cover, and the rules for taking a link in. */
class LinkList {
    public readonly covered = new Set<string>();
    public isCut = false;
    public readonly known = new Map<string | undefined, InventoryEntry>();
    public readonly taken = new Set<string | undefined>();
    public readonly isPathAllowed: (pathWithQuery: string) => boolean;
    public readonly site: string;

    public constructor(site: string, isPathAllowed: (pathWithQuery: string) => boolean) {
        this.site = site;
        this.isPathAllowed = isPathAllowed;
    }

    /** Takes a link in when it leads to a page of the site that robots.txt allows and the list does not hold yet. */
    public add(href: string, base: string): void {
        const url = pageUrl(href, base, this.site)?.href;
        const key = url === undefined ? undefined : urlKey(url);

        if (url === undefined || this.known.has(key) || !isAllowedUrl(this.isPathAllowed, url)) {
            return;
        }

        if (this.known.size >= MAX_INVENTORY_URLS) {
            this.isCut = true;
        } else {
            this.known.set(key, { section: sectionOf(url), url });
        }
    }

    /** Marks a page as read and takes the links of an answered page in. */
    public absorb(page: PageResponse): void {
        this.taken.add(urlKey(page.url));
        this.taken.add(urlKey(page.finalUrl));
        this.covered.add(sectionOf(page.finalUrl));

        if (page.status === 200) {
            for (const { href } of parsedBody(page).anchors) {
                this.add(href, page.finalUrl);
            }
        }
    }
}

/** Reads one round and takes in what it answered; returns the addresses that got no answer, and whether any page answered. */
const readRound = async (list: LinkList, batch: string[], read: FollowInput["read"]): Promise<{ isAnswered: boolean; missed: string[] }> => {
    const answers = await read(batch);
    const missed: string[] = [];

    for (const [index, url] of batch.entries()) {
        const answer = answers[index];

        list.taken.add(urlKey(url));

        if (answer === undefined) {
            missed.push(url);
        } else {
            list.absorb(answer);
        }
    }

    return { isAnswered: missed.length < batch.length, missed };
};

const followLinks = async ({ budget, isPathAllowed, onlySections, pages, read, rotation, site }: FollowInput): Promise<Followed> => {
    const list = new LinkList(site, isPathAllowed);
    const notReached: string[] = [];
    let remaining = budget;

    for (const page of pages) {
        list.absorb(page);
    }

    // The pages the caller asked for first are known, whether or not a read page links to them.
    const asked = rotation ?? [];

    for (const url of asked) {
        list.add(url, url);
    }

    while (remaining > 0) {
        // The sections as they count now: many pages below one first segment are one section.
        const { entries, fold } = foldedSections([...list.known.values()]);
        const covered = new Set([...list.covered].map((section) => fold(section)));
        const batch = sampleOf({ budget: Math.min(remaining, ROUND), covered, entries, onlySections, rotation, taken: list.taken });

        if (batch.length === 0) {
            break;
        }

        remaining -= batch.length;

        // eslint-disable-next-line no-await-in-loop -- the next round is chosen from the links this one found
        const round = await readRound(list, batch, read);

        notReached.push(...round.missed);

        // Nothing answered: the deadline has passed, or the site is not answering. More rounds would only wait.
        if (!round.isAnswered) {
            break;
        }
    }

    return { entries: [...list.known.values()], notReached, truncated: list.isCut };
};

export type { Followed, FollowInput };
export { followLinks };
