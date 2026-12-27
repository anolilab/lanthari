/* eslint-disable unicorn/no-array-sort, unicorn/prefer-iterator-to-array -- the lib target has no toSorted or Iterator#toArray; every array sorted here is a copy */
import type { InventoryEntry } from "@/lib/site-check/http-types";
import { urlKey } from "@/lib/site-check/scan/scan";

/**
 * Which pages of the site's page list one check reads, after the pages it always reads (the start page, the navigation, the
 * legal pages, the pinned pages). In this order, until the budget is used:
 *
 * 1. one page per section that no page read so far belongs to, the most recently changed first, so every kind of page is
 *    in every check; when a rotation list is given they take at most half of what is left, so the rotation moves too;
 * 2. the pages of the rotation list, in its order (the service sends the pages never checked, then the ones checked longest ago);
 * 3. the rest of each section, in turn: one page from each section, largest section first, then the next from each.
 *
 * The same page list, budget and rotation always give the same sample: every sort ends on the address.
 */

interface SampleInput {
    budget: number;
    /** The sections a page already read belongs to. */
    covered: ReadonlySet<string>;
    entries: ReadonlyArray<InventoryEntry>;
    /** Only the section pages, largest section first: no rotation and no rest. For a step that wants one page of each kind and nothing else. */
    onlySections?: boolean | undefined;
    /** The pages to read after the section pages, in order. Without it the rest of each section follows in turn. */
    rotation?: ReadonlyArray<string> | undefined;
    /** Keys (`urlKey`) of the pages already read or chosen. */
    taken: ReadonlySet<string | undefined>;
}

/** A date and time without a zone (`2026-12-05T10:00:00`) is read as UTC, so the order of two checks does not depend on the time zone of the machine. */
const WITHOUT_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

const inUtc = (lastmod: string): string => (WITHOUT_ZONE.test(lastmod.trim()) ? `${lastmod.trim()}Z` : lastmod);

const time = (lastmod: string | undefined): number => {
    const parsed = lastmod === undefined ? NaN : Date.parse(inUtc(lastmod));

    return Number.isNaN(parsed) ? -Infinity : parsed;
};

const compareText = (a: string, b: string): number => {
    if (a === b) {
        return 0;
    }

    return a < b ? -1 : 1;
};

/** Most recent first; a page without a date after the dated ones; the address decides between equals. */
const recentFirst = (a: InventoryEntry, b: InventoryEntry): number => {
    const difference = time(b.lastmod) - time(a.lastmod);

    return difference !== 0 && !Number.isNaN(difference) ? difference : compareText(a.url, b.url);
};

const bySection = (entries: ReadonlyArray<InventoryEntry>): Map<string, InventoryEntry[]> => {
    const sections = new Map<string, InventoryEntry[]>();

    for (const entry of [...entries].sort(recentFirst)) {
        sections.set(entry.section, [...(sections.get(entry.section) ?? []), entry]);
    }

    return sections;
};

/** Larger sections first, then by name. */
const largestFirst = (a: { name: string; size: number }, b: { name: string; size: number }): number => b.size - a.size || compareText(a.name, b.name);

/** One page of each section in turn, largest section first (then by name), until `limit` pages are listed. */
const inTurns = (entries: ReadonlyArray<InventoryEntry>, limit: number): InventoryEntry[] => {
    const sections = [...bySection(entries)].map(([name, members]) => {
        return { members, name, size: members.length };
    });
    const chosen: InventoryEntry[] = [];
    let round = 0;

    sections.sort(largestFirst);

    while (chosen.length < limit) {
        const column = sections.flatMap(({ members }) => members.slice(round, round + 1));

        if (column.length === 0) {
            break;
        }

        chosen.push(...column.slice(0, limit - chosen.length));
        round += 1;
    }

    return chosen;
};

/** The pages not yet taken, by address, each once, in list order. */
const untaken = (entries: ReadonlyArray<InventoryEntry>, taken: ReadonlySet<string | undefined>): Map<string | undefined, InventoryEntry> => {
    const keyed = new Map<string | undefined, InventoryEntry>();

    for (const entry of entries) {
        const key = urlKey(entry.url);

        if (!taken.has(key) && !keyed.has(key)) {
            keyed.set(key, entry);
        }
    }

    return keyed;
};

/**
 * One page of each section nothing has been read from: the most recent first, or the largest section first. The page of a section
 * is its most recently changed one, or, when a rotation is given, the one the rotation names first (the one read least recently),
 * so the section pages move through a section from check to check instead of being the same page every time.
 */
const sectionPages = (
    keyed: ReadonlyMap<string | undefined, InventoryEntry>,
    covered: ReadonlySet<string>,
    isLargestFirst: boolean,
    rotationRank: ReadonlyMap<string | undefined, number>,
): InventoryEntry[] => {
    const open = bySection([...keyed.values()].filter((entry) => !covered.has(entry.section)));
    const rank = (entry: InventoryEntry): number => rotationRank.get(urlKey(entry.url)) ?? Number.POSITIVE_INFINITY;
    const representatives = [...open].flatMap(([name, members]) => {
        // `members` is most recent first; the stable minimum keeps that order among pages the rotation does not name.
        const first = members.reduce<InventoryEntry | undefined>((best, entry) => (best === undefined || rank(entry) < rank(best) ? entry : best), undefined);

        return first === undefined ? [] : [{ entry: first, name, size: members.length }];
    });

    representatives.sort((a, b) => (isLargestFirst ? largestFirst(a, b) : recentFirst(a.entry, b.entry)));

    return representatives.map(({ entry }) => entry);
};

const sampleOf = ({ budget, covered, entries, onlySections = false, rotation, taken }: SampleInput): string[] => {
    if (budget <= 0) {
        return [];
    }

    const keyed = untaken(entries, taken);
    const chosen: InventoryEntry[] = [];
    const take = (list: ReadonlyArray<InventoryEntry>, limit: number): void => {
        for (const entry of list) {
            const key = urlKey(entry.url);

            if (chosen.length < limit && keyed.delete(key)) {
                chosen.push(entry);
            }
        }
    };

    // 1. One page of each section nothing has been read from.
    take(
        sectionPages(keyed, covered, onlySections, new Map((rotation ?? []).map((url, index) => [urlKey(url), index]))),
        onlySections || rotation === undefined || rotation.length === 0 ? budget : Math.ceil(budget / 2),
    );

    if (!onlySections) {
        // 2. The rotation, in the order it was given, 3. then the rest, one page of each section in turn.
        take(
            (rotation ?? []).flatMap((url) => {
                const entry = keyed.get(urlKey(url));

                return entry === undefined ? [] : [entry];
            }),
            budget,
        );
        take(inTurns([...keyed.values()], budget - chosen.length), budget);
    }

    return chosen.map((entry) => entry.url);
};

export type { SampleInput };
export { sampleOf };
