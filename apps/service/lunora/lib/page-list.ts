/**
 * The page list of a site, below the functions of `lunora/inventory.ts`: the counts kept on the site, and the reads and writes a run
 * does on the rows.
 *
 * The rows are the pages the check knows of (`site_inventory`). The site keeps what a person looks at (how many pages, how many were
 * read, in which sections) as counts, which every write to the rows updates in the same transaction, so showing the list reads no
 * row. A run writes a row only for a page it tried to read.
 */
import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import { pageKey } from "./page-key.js";

/** The most pages one site's list holds. The engine cuts its own list at the same number. */
export const MAX_ROWS = 10_000;

/** The longest address a row holds, and so the longest the rotation sends to the engine (which refuses longer ones). */
export const MAX_STORED_ADDRESS = 1024;

const DAY_MS = 24 * 3_600_000;
/** Days a page counts as checked lately. */
export const COVERAGE_DAYS = 30;
/** Sections told apart in the counts; the pages of any further section are counted together. */
const MAX_SECTIONS = 200;
const OTHER_SECTIONS = "…";
/** The most page keys `markRead` looks up in one statement. */
const KEY_BATCH = 200;

export type PageList = NonNullable<Doc<"sites">["pageList"]>;

export const dayOf = (at: number): number => Math.floor(at / DAY_MS);

/** The counts of a site's page list, open for changes: write them back once, with `closeCounts`. */
export interface Counts {
    days: Map<number, number>;
    list: PageList;
    sections: Map<string, number>;
}

export const openCounts = (site: Doc<"sites">, at: number): Counts => {
    const list: PageList = site.pageList ?? { at, checkedByDay: [], discovery: 0, known: 0, missed: 0, read: 0, rows: 0, sections: [], source: "sitemap", truncated: false };

    return { days: new Map(list.checkedByDay.map((entry) => [entry.day, entry.count])), list: { ...list }, sections: new Map(list.sections.map((entry) => [entry.section, entry.count])) };
};

/** The list with its counts written back: the days older than the window dropped, the sections in order of size. */
export const closeCounts = (counts: Counts, now: number): PageList => {
    const oldest = dayOf(now) - COVERAGE_DAYS;

    return {
        ...counts.list,
        checkedByDay: [...counts.days].filter(([day, count]) => day > oldest && count > 0).map(([day, count]) => ({ count, day })),
        // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
        sections: [...counts.sections].filter(([, count]) => count > 0).map(([section, count]) => ({ count, section })).sort((a, b) => b.count - a.count || a.section.localeCompare(b.section, "en")),
    };
};

const slotOf = (counts: Counts, section: string): string => (counts.sections.has(section) || counts.sections.size < MAX_SECTIONS ? section : OTHER_SECTIONS);

const bump = (map: Map<string, number>, key: string, by: number): void => {
    map.set(key, Math.max(0, (map.get(key) ?? 0) + by));
};

export const countSection = (counts: Counts, section: string, by: 1 | -1): void => {
    bump(counts.sections, by === 1 ? slotOf(counts, section) : counts.sections.has(section) ? section : OTHER_SECTIONS, by);
};

/** A page was read: counts its day, and takes it off the day of its earlier read. */
export const countRead = (counts: Counts, before: number, after: number): void => {
    if (before === 0) {
        counts.list.read += 1;
    } else if (counts.days.has(dayOf(before))) {
        counts.days.set(dayOf(before), Math.max(0, (counts.days.get(dayOf(before)) ?? 0) - 1));
    }

    counts.days.set(dayOf(after), (counts.days.get(dayOf(after)) ?? 0) + 1);
};

/** A row went: takes it out of every count it was in. */
export const countRemoved = (counts: Counts, row: Pick<Doc<"site_inventory">, "lastCheckedAt" | "missedAt" | "section">): void => {
    counts.list.rows = Math.max(0, counts.list.rows - 1);
    countSection(counts, row.section, -1);

    if (row.lastCheckedAt > 0) {
        counts.list.read = Math.max(0, counts.list.read - 1);

        if (counts.days.has(dayOf(row.lastCheckedAt))) {
            counts.days.set(dayOf(row.lastCheckedAt), Math.max(0, (counts.days.get(dayOf(row.lastCheckedAt)) ?? 0) - 1));
        }
    }

    if (typeof row.missedAt === "number") {
        counts.list.missed = Math.max(0, counts.list.missed - 1);
    }
};

/** The row of a page, found by its normalised address. */
export const rowOf = async (ctx: QueryCtx, siteId: Id<"sites">, address: string): Promise<Doc<"site_inventory"> | null> =>
    ctx.db
        .query("site_inventory")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId).eq("key", pageKey(address)))
        .first();

/** The addresses to send the engine as the rotation: pages never tried first, then the ones tried longest ago. */
export const rotationFor = async (ctx: QueryCtx, siteId: Id<"sites">, budget: number): Promise<string[]> => {
    const rows = await ctx.db
        .query("site_inventory")
        .withIndex("byAttempted", (q) => q.eq("siteId", siteId))
        .take(budget);

    return rows.map((row) => row.url);
};

/**
 * Whether the list holds a page, in any of the forms it may be written in: one indexed read. An address too long for a row is never
 * stored, so it is never missing from the list either.
 */
export const isListed = async (ctx: QueryCtx, siteId: Id<"sites">, address: string): Promise<boolean> => address.length > MAX_STORED_ADDRESS || (await rowOf(ctx, siteId, address)) !== null;

/**
 * Marks what a check tried: every page it tried to read moves to the back of the rotation, the ones it read are also marked as
 * read, and which check read them. Only these rows are written. Returns the keys of the pages read for the first time.
 */
export const markRead = async (ctx: MutationCtx, site: Doc<"sites">, runId: Id<"runs">, tried: ReadonlyArray<string>, read: ReadonlyArray<string>): Promise<Set<string>> => {
    const readKeys = new Set(read.map((address) => pageKey(address)));
    const keys = [...new Set([...tried, ...read].filter((address) => address.length <= MAX_STORED_ADDRESS).map((address) => pageKey(address)))];
    const rows: Doc<"site_inventory">[] = [];

    for (let start = 0; start < keys.length; start += KEY_BATCH) {
        const chunk = keys.slice(start, start + KEY_BATCH);
        // eslint-disable-next-line no-await-in-loop -- one statement per chunk of keys
        const { page } = await ctx.db.site_inventory.findMany({ limit: chunk.length, where: { key: { in: chunk }, siteId: site._id } });

        rows.push(...page);
    }

    const counts = openCounts(site, ctx.now);
    const first = new Set<string>();

    for (const row of rows) {
        if (readKeys.has(row.key)) {
            countRead(counts, row.lastCheckedAt, ctx.now);

            if (row.lastCheckedAt === 0) {
                first.add(row.key);
            }
        }
    }

    await Promise.all(rows.map(async (row) => ctx.db.patch("site_inventory", row._id, readKeys.has(row.key) ? { lastAttemptedAt: ctx.now, lastCheckedAt: ctx.now, lastRunId: runId } : { lastAttemptedAt: ctx.now })));

    if (site.pageList !== undefined) {
        await ctx.db.patch("sites", site._id, { pageList: closeCounts(counts, ctx.now) });
    }

    return first;
};

/** Deletes up to `limit` rows of a site; returns how many. For `runs.eraseSiteRuns`. */
export const eraseRows = async (ctx: MutationCtx, siteId: Id<"sites">, limit: number): Promise<number> => {
    const rows = await ctx.db
        .query("site_inventory")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId))
        .take(limit);

    await Promise.all(rows.map(async (row) => ctx.db.delete("site_inventory", row._id)));

    return rows.length;
};
