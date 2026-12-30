/**
 * The page list of a site: every page the check knows of, kept between checks so each one can read a different part of it.
 *
 * A discovery (what the engine listed after a check) is taken in by the check's action in steps, each its own mutation on the site's
 * shard: `begin` opens it, `snapshot` lets the action see the rows, `record` writes the pages that are new or changed, `miss` marks
 * the pages the discovery did not list, `close` ends it. A discovery that lists what the last one did, with no page waiting to be
 * dropped, writes no row at all. The rows a run reads and marks (`rotationFor`, `markRead`) are in `lib/page-list.ts`.
 *
 * `summary` and `list` are what the website's settings show; `summary` reads the counts kept on the site, not the rows.
 *
 * Bounded at `MAX_ROWS` rows a site. The rows hold addresses of the customer's public site, nothing personal; they go with the
 * site and with the organisation.
 */
import { LunoraError } from "@lunora/errors";

import type { Doc, Id, MutationCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { dropFactsOf } from "./lib/change-rows.js";
import { closeCounts, COVERAGE_DAYS, countRemoved, countSection, dayOf, MAX_ROWS, MAX_STORED_ADDRESS, openCounts } from "./lib/page-list.js";
import { pageKey } from "./lib/page-key.js";
import { siteOf } from "./lib/site.js";
import { rlsInternalMutation, rlsInternalQuery, rlsQuery } from "./policies/index.js";

const RECORD_BATCH = 200;
const SNAPSHOT_BATCH = 500;
const PAGE_SIZE = 50;
const MAX_SEARCH = 200;
const MAX_SECTIONS = 12;
const MAX_MISS_BATCH = 200;
/** Keys per `where ... in` read: D1 allows 100 bound parameters in a statement, and the site is one more. */
const KEY_CHUNK = 50;

/** The rows of a site for these keys, in chunks of `KEY_CHUNK`. */
const rowsForKeys = async (ctx: MutationCtx, siteId: Id<"sites">, keys: ReadonlyArray<string>): Promise<Map<string, Doc<"site_inventory">>> => {
    const chunks = Array.from({ length: Math.ceil(keys.length / KEY_CHUNK) }, (_value, index) => keys.slice(index * KEY_CHUNK, (index + 1) * KEY_CHUNK));
    const pages = await Promise.all(
        chunks.map(async (chunk) => (await ctx.db.site_inventory.findMany({ limit: chunk.length, where: { key: { in: chunk }, siteId } })).page),
    );

    return new Map(pages.flat().map((row) => [row.key, row]));
};

const sourceValidator = v.union(v.literal("sitemap"), v.literal("links"));
const entryValidator = v.object({ lastmod: v.optional(v.string()), section: v.string(), url: v.string() });

/** The site on this shard, when the call is for it: the page list belongs to one organisation. */
const siteFor = async (ctx: MutationCtx, args: { organizationId: string; siteId: Id<"sites"> }): Promise<Doc<"sites">> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    return siteOf(ctx, args.siteId, args.organizationId);
};

/**
 * Opens a discovery. `at` names it (the check's start): a repeated delivery of the same one opens the same discovery, so a page is
 * never counted as missed twice by one check. `isWhole` is true for a discovery that saw the whole sitemap, the only kind that may
 * say a page is gone; only those are counted. Returns what the last complete discovery listed and how many pages were waiting to be
 * dropped, and forgets the first: a discovery that does not reach `close` leaves nothing to compare with.
 */
export const begin = rlsInternalMutation
    .input({ at: v.number(), isWhole: v.boolean(), organizationId: v.string(), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<{ discovery: number; fingerprint: string | null; missed: number }> => {
        const site = await siteFor(ctx, args);
        const counts = openCounts(site, args.at);
        const before = { fingerprint: counts.list.fingerprint ?? null, missed: counts.list.missed };
        const isRepeat = site.pageList !== undefined && site.pageList.at === args.at;

        counts.list.at = args.at;
        counts.list.discovery += args.isWhole && !isRepeat ? 1 : 0;
        counts.list.fingerprint = null;
        await ctx.db.patch("sites", site._id, { pageList: closeCounts(counts, ctx.now) });

        return { discovery: counts.list.discovery, ...before };
    });

/** The rows of a site in the order of their keys, from the key `after` on, for the action to compare a discovery with. */
export const snapshot = rlsInternalQuery
    .input({ after: v.optional(v.string()), organizationId: v.string(), siteId: v.id("sites") })
    .query(async ({ args, ctx }): Promise<{ last: string | null; rows: { key: string; lastmod: string | null; missed: boolean; section: string }[] }> => {
        const site = await ctx.db.get("sites", args.siteId);

        if (!site || site.organizationId !== args.organizationId) {
            return { last: null, rows: [] };
        }

        const rows = await ctx.db
            .query("site_inventory")
            .withIndex("bySiteKey", (q) => (args.after === undefined ? q.eq("siteId", args.siteId) : q.eq("siteId", args.siteId).gt("key", args.after)))
            .take(SNAPSHOT_BATCH);

        return {
            last: rows.length === SNAPSHOT_BATCH ? (rows.at(-1)?.key ?? null) : null,
            rows: rows.map((row) => {
                return { key: row.key, lastmod: row.lastmod ?? null, missed: typeof row.missedAt === "number", section: row.section };
            }),
        };
    });

/**
 * Takes in the pages of a discovery that are new, or whose section or date changed, or that were waiting to be dropped (they are
 * listed again). The action leaves out every other page: its row needs no write. A page whose address is too long for a row is not
 * stored. While the list is at its cap, new pages are left out.
 */
export const record = rlsInternalMutation
    .input({ discovery: v.number(), entries: v.array(entryValidator), organizationId: v.string(), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<{ added: number }> => {
        // react-doctor-disable-next-line react-doctor/async-defer-await -- the shard and site check must run before any early return
        const site = await siteFor(ctx, args);

        if (args.entries.length > RECORD_BATCH) {
            return { added: 0 };
        }

        const entries = [...new Map(args.entries.filter((entry) => entry.url.length <= MAX_STORED_ADDRESS).map((entry) => [pageKey(entry.url), entry])).entries()];
        const rows = await rowsForKeys(ctx, args.siteId, entries.map(([key]) => key));
        const existing = entries.map(([key]) => rows.get(key) ?? null);
        const counts = openCounts(site, ctx.now);
        const writes: Promise<unknown>[] = [];
        let added = 0;

        for (const [index, [key, entry]] of entries.entries()) {
            const row = existing[index];

            if (row) {
                // A patch cannot set a field to `undefined`: a page that lost its date keeps the old one.
                const changes = {
                    ...(row.section === entry.section ? {} : { section: entry.section }),
                    ...(entry.lastmod === undefined || entry.lastmod === row.lastmod ? {} : { lastmod: entry.lastmod }),
                    ...(typeof row.missedAt === "number" ? { missedAt: null } : {}),
                };

                if (Object.keys(changes).length > 0) {
                    if (changes.section !== undefined) {
                        countSection(counts, row.section, -1);
                        countSection(counts, entry.section, 1);
                    }

                    if (typeof row.missedAt === "number") {
                        counts.list.missed = Math.max(0, counts.list.missed - 1);
                    }

                    writes.push(ctx.db.patch("site_inventory", row._id, changes));
                }
            } else if (counts.list.rows < MAX_ROWS) {
                counts.list.rows += 1;
                countSection(counts, entry.section, 1);
                added += 1;
                writes.push(
                    ctx.db.insert("site_inventory", {
                        firstSeenAt: ctx.now,
                        key,
                        lastAttemptedAt: 0,
                        lastCheckedAt: 0,
                        lastmod: entry.lastmod,
                        organizationId: args.organizationId,
                        section: entry.section,
                        siteId: args.siteId,
                        url: entry.url,
                    }),
                );
            }
        }

        await Promise.all(writes);
        await ctx.db.patch("sites", args.siteId, { pageList: closeCounts(counts, ctx.now) });

        return { added };
    });

/**
 * Marks pages a whole-sitemap discovery did not list: a page is marked missed by this discovery, and dropped when the one before
 * it missed it too. Called again for the same discovery (a repeated delivery) it changes nothing.
 */
export const miss = rlsInternalMutation
    .input({ discovery: v.number(), keys: v.array(v.string()), organizationId: v.string(), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<{ dropped: number }> => {
        // react-doctor-disable-next-line react-doctor/async-defer-await -- the shard and site check must run before any early return
        const site = await siteFor(ctx, args);

        if (args.keys.length > MAX_MISS_BATCH) {
            return { dropped: 0 };
        }

        const found = await rowsForKeys(ctx, args.siteId, args.keys);
        const rows = args.keys.map((key) => found.get(key)).filter((row): row is Doc<"site_inventory"> => row !== undefined);
        const counts = openCounts(site, ctx.now);
        const writes: Promise<unknown>[] = [];
        let dropped = 0;

        for (const row of rows) {
            if (row.missedAt === args.discovery) {
                continue;
            }

            if (row.missedAt === args.discovery - 1) {
                countRemoved(counts, row);
                dropped += 1;
                writes.push(ctx.db.delete("site_inventory", row._id), dropFactsOf(ctx, args.siteId, row.key));
            } else {
                if (typeof row.missedAt !== "number") {
                    counts.list.missed += 1;
                }

                writes.push(ctx.db.patch("site_inventory", row._id, { missedAt: args.discovery }));
            }
        }

        await Promise.all(writes);
        await ctx.db.patch("sites", args.siteId, { pageList: closeCounts(counts, ctx.now) });

        return { dropped };
    });

/** Ends a discovery that took in everything: what the engine said of the site, and what it listed, for the next one to compare with. */
export const close = rlsInternalMutation
    .input({ at: v.number(), fingerprint: v.string(), isCut: v.boolean(), known: v.number(), organizationId: v.string(), siteId: v.id("sites"), source: sourceValidator })
    .mutation(async ({ args, ctx }): Promise<null> => {
        const site = await siteFor(ctx, args);
        const counts = openCounts(site, args.at);

        counts.list.at = args.at;
        counts.list.fingerprint = args.fingerprint;
        counts.list.known = args.known;
        counts.list.source = args.source;
        counts.list.truncated = args.isCut;
        await ctx.db.patch("sites", args.siteId, { pageList: closeCounts(counts, ctx.now) });

        return null;
    });

export interface InventorySummary {
    /** When the list was last made. */
    at: number | null;
    /** Pages read by a check in the last 30 days. */
    checkedRecently: number;
    known: number;
    /** Pages no check has read yet. */
    neverChecked: number;
    sections: { count: number; section: string }[];
    source: "links" | "sitemap" | null;
    /** Whether the list is cut at its cap. */
    truncated: boolean;
}

/** What the website's settings say about its page list: how many pages, where from, how much was read lately, the biggest sections. One site read: the counts live on the site. */
export const summary = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<InventorySummary> => {
    const { organizationId } = await requireAction(ctx, "sites.read");
    const { pageList } = await siteOf(ctx, siteId, organizationId);
    const oldest = dayOf(ctx.now) - COVERAGE_DAYS;

    return {
        at: pageList?.at ?? null,
        checkedRecently: (pageList?.checkedByDay ?? []).filter((entry) => entry.day > oldest).reduce((sum, entry) => sum + entry.count, 0),
        known: pageList?.rows ?? 0,
        neverChecked: Math.max(0, (pageList?.rows ?? 0) - (pageList?.read ?? 0)),
        sections: (pageList?.sections ?? []).slice(0, MAX_SECTIONS),
        source: pageList?.source ?? null,
        truncated: pageList?.truncated ?? false,
    };
});

export interface InventoryRow {
    lastCheckedAt: number | null;
    section: string;
    url: string;
}

/**
 * One page of the list, in address order, from the address `after` on. `prefix` keeps the ones that start with it (a person types
 * a path: the client turns it into an address on the site).
 */
export const list = rlsQuery
    .input({ after: v.optional(v.string().max(2048)), prefix: v.optional(v.string().max(MAX_SEARCH)), siteId: v.id("sites") })
    .query(async ({ args: { after, prefix, siteId }, ctx }): Promise<{ more: boolean; rows: InventoryRow[] }> => {
        const { organizationId } = await requireAction(ctx, "sites.read");

        await siteOf(ctx, siteId, organizationId);

        const start = after ?? prefix ?? "";
        const rows = await ctx.db
            .query("site_inventory")
            .withIndex("bySiteUrl", (q) => q.eq("siteId", siteId).gte("url", start))
            .take(PAGE_SIZE + 2);
        // The rows are in address order, so once one does not start with the prefix none after it does.
        const matching = rows.filter((row) => (after === undefined || row.url !== after) && (prefix === undefined || row.url.startsWith(prefix)));

        return {
            more: matching.length > PAGE_SIZE,
            rows: matching.slice(0, PAGE_SIZE).map((row) => {
                return { lastCheckedAt: row.lastCheckedAt === 0 ? null : row.lastCheckedAt, section: row.section, url: row.url };
            }),
        };
    });
