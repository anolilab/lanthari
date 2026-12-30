/**
 * The stored result of the free check (`public_check_snapshots`). Every finished check is kept as a snapshot for `SNAPSHOT.keepDays` behind a random
 * link, so the visitor can send it; a check of the same page and language within `SNAPSHOT.reuseHours` is answered from the snapshot, so a page is run
 * at most every six hours (per language). The rows hold a public website's report and nothing of the visitor.
 *
 * `public_check_blocks` is the durable answer to an objection: the hosts the free check does not read (`blockHost`, `unblockHost`, `blocked`).
 *
 * Root-scoped, like the counters: the free check has no organisation. The functions are internal: the Worker's routes call them (`lunora/http.ts`),
 * the report is the one the engine made (the browser never sends one), and a link is the whole authorisation to read.
 */
import { internal } from "#lunora/_generated/internal.js";
import type { MutationCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { bareHostOf } from "./lib/check-block.js";
import { maskFreeReportJson } from "./lib/free-report-mask.js";
import { requireRoot, ROOT_SHARD } from "./lib/platform-admin.js";
import { SNAPSHOT } from "./lib/public-check-limits.js";
import { rlsInternalMutation, rlsInternalQuery } from "./policies/index.js";

/** The most expired snapshots one `prune` run deletes; a full batch schedules the next run. */
const PRUNE_BATCH = 20;

const DAY = 86_400_000;

const localeValidator = v.union(v.literal("de"), v.literal("en"));

/** What a snapshot answers with: the report as the engine made it, and when. */
export interface Snapshot {
    createdAt: number;
    expiresAt: number;
    json: string;
    locale: "de" | "en";
    origin: string;
    token: string;
}

/** The newest snapshot of this page and language made at or after `since`, or none. */
export const find = rlsInternalQuery
    .input({ locale: localeValidator, origin: v.string().max(2100), since: v.number() })
    .query(async ({ args, ctx }): Promise<Snapshot | null> => {
        const row = await ctx.db
            .query("public_check_snapshots")
            .withIndex("byOrigin", (q) => q.eq("origin", args.origin).eq("locale", args.locale).gte("createdAt", args.since))
            .order("desc")
            .first();

        return row && row.expiresAt > ctx.now ? row : null;
    });

/**
 * Keeps the report of a finished check and gives the snapshot. When a snapshot of the same page and language was made within the reuse window in
 * the meantime (two checks that ran at once), that one is given and nothing more is stored, so a page has one link per window; `created` says
 * which happened, so the caller answers with the report the link opens.
 */
export const save = rlsInternalMutation
    .input({ json: v.string().max(1_500_000), locale: localeValidator, origin: v.string().max(2100), token: v.string().min(20).max(64) })
    .mutation(async ({ args, ctx }): Promise<Snapshot & { created: boolean }> => {
        const since = ctx.now - SNAPSHOT.reuseHours * 3_600_000;
        const existing = await ctx.db
            .query("public_check_snapshots")
            .withIndex("byOrigin", (q) => q.eq("origin", args.origin).eq("locale", args.locale).gte("createdAt", since))
            .order("desc")
            .first();

        if (existing && existing.expiresAt > ctx.now) {
            return { ...existing, created: false };
        }

        // The one place a free report is stored: every e-mail address and phone number in its texts goes (`lib/free-report-mask.ts`), whoever calls.
        const row = { createdAt: ctx.now, expiresAt: ctx.now + SNAPSHOT.keepDays * DAY, json: maskFreeReportJson(args.json), locale: args.locale, origin: args.origin, token: args.token };

        await ctx.db.insert("public_check_snapshots", row);

        return { ...row, created: true };
    });

/** The snapshot a link names, unless it has expired; an unknown link and an expired one are the same answer. */
export const read = rlsInternalQuery.input({ token: v.string().max(64) }).query(async ({ args, ctx }): Promise<Snapshot | null> => {
    const row = await ctx.db
        .query("public_check_snapshots")
        .withIndex("byToken", (q) => q.eq("token", args.token))
        .first();

    return row && row.expiresAt > ctx.now ? row : null;
});

/** One line of the platform admin's list: which website was checked, in which language and when. Not the report and not its link. */
export interface RecentCheck {
    checkedAt: number;
    locale: "de" | "en";
    origin: string;
}

/** The most rows one page of `recent` reads: a row holds its whole report (up to 1.5 MB), and the store reads whole rows. */
const RECENT_PAGE = 20;

/**
 * The websites whose stored result still stands, newest first, one page at a time (`expiresAt` is `createdAt` plus a fixed time, so its index has the order).
 * A check answered from a stored result adds none. Internal: the platform admin reads it through `public_check_admin:adminRecent`.
 */
export const recent = rlsInternalQuery.input({ cursor: v.union(v.string().max(500), v.null()) }).query(async ({ args, ctx }): Promise<{ checks: RecentCheck[]; cursor: string | null }> => {
    requireRoot(ctx);

    const { continueCursor, isDone, page } = await ctx.db
        .query("public_check_snapshots")
        .withIndex("byExpiry", (q) => q.gt("expiresAt", ctx.now))
        .order("desc")
        .paginate({ cursor: args.cursor, numItems: RECENT_PAGE });

    return { checks: page.map(({ createdAt, locale, origin }) => ({ checkedAt: createdAt, locale, origin })), cursor: isDone ? null : continueCursor };
});

/** Deletes the snapshots whose time is over. `lunora/crons.ts` runs this every night; a read refuses an expired one meanwhile. */
export const prune = rlsInternalMutation.mutation(async ({ ctx }): Promise<{ deleted: number }> => {
    requireRoot(ctx);

    const expired = await ctx.db
        .query("public_check_snapshots")
        .withIndex("byExpiry", (q) => q.lt("expiresAt", ctx.now))
        .take(PRUNE_BATCH);

    await Promise.all(expired.map((row) => ctx.db.delete("public_check_snapshots", row._id)));

    if (expired.length === PRUNE_BATCH) {
        await ctx.scheduler.runAfter(0, internal.public_checks.prune, {}, { shardKey: ROOT_SHARD });
    }

    return { deleted: expired.length };
});

/** The most rows one `removeHost` round deletes; the rounds go on until none is left. */
const REMOVE_BATCH = 20;

/** Deletes every snapshot of the bare host and of its `www.` form, in both languages, round by round; how many went. */
const deleteSnapshotsOf = async (ctx: Pick<MutationCtx, "db">, bare: string): Promise<number> => {
    let deleted = 0;

    for (const origin of [`https://${bare}`, `https://www.${bare}`]) {
        for (let round = 0; round < 50; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- each round reads what the one before left
            const rows = await ctx.db
                .query("public_check_snapshots")
                .withIndex("byOrigin", (q) => q.eq("origin", origin))
                .take(REMOVE_BATCH);

            if (rows.length === 0) {
                break;
            }

            // eslint-disable-next-line no-await-in-loop -- the rows of this round go before the next read
            await Promise.all(rows.map((row) => ctx.db.delete("public_check_snapshots", row._id)));
            deleted += rows.length;
        }
    }

    return deleted;
};

/**
 * Deletes every snapshot of a website, at once: the way to meet the request of the one who runs it. The host as written (`example.de`, `www.example.de`,
 * `münchen.de`; a scheme or path is ignored): it is turned into the name the check stored (`https://` plus the punycode host), and the `www.` and the bare
 * form both go, in both languages. A check of the site after that stores a new one (only the site's robots.txt stops that), unless the host is blocked
 * (`blockHost`). Internal: only other functions of the Worker reach it, the framework refuses an internal function at the external RPC boundary. The operator
 * reaches it through the platform-admin action `public_check_admin:adminRemoveHost` (`lunora/public-check-admin.ts`), never from a page.
 */
export const removeHost = rlsInternalMutation.input({ host: v.string().min(1).max(253) }).mutation(async ({ args, ctx }): Promise<{ deleted: number }> => {
    requireRoot(ctx);

    const bare = bareHostOf(args.host);

    return { deleted: bare === undefined ? 0 : await deleteSnapshotsOf(ctx, bare) };
});

/**
 * The durable answer to an objection: removes the host's snapshots (as `removeHost`) and writes the host on the block list (`public_check_blocks`), so the free
 * check refuses it from then on, before any engine run or reuse (`lib/public-check.ts`), until `unblockHost`. The host as `removeHost` reads it, `www.` or not.
 * Calling it again for a blocked host changes nothing but the note. Internal like `removeHost`: the operator calls `public_check_admin:adminBlockHost`.
 */
export const blockHost = rlsInternalMutation
    .input({ host: v.string().min(1).max(253), note: v.optional(v.string().max(500)) })
    .mutation(async ({ args, ctx }): Promise<{ blocked: boolean; deleted: number; host: string | null }> => {
        requireRoot(ctx);

        const bare = bareHostOf(args.host);

        if (bare === undefined) {
            return { blocked: false, deleted: 0, host: null };
        }

        const deleted = await deleteSnapshotsOf(ctx, bare);
        const existing = await ctx.db
            .query("public_check_blocks")
            .withIndex("byHost", (q) => q.eq("host", bare))
            .first();

        if (existing) {
            await ctx.db.patch("public_check_blocks", existing._id, { note: args.note ?? existing.note });
        } else {
            await ctx.db.insert("public_check_blocks", { createdAt: ctx.now, host: bare, ...(args.note === undefined ? {} : { note: args.note }) });
        }

        return { blocked: true, deleted, host: bare };
    });

/** Takes a host off the block list: the free check reads the site again. The snapshots `blockHost` deleted stay deleted. */
export const unblockHost = rlsInternalMutation.input({ host: v.string().min(1).max(253) }).mutation(async ({ args, ctx }): Promise<{ removed: number }> => {
    requireRoot(ctx);

    const bare = bareHostOf(args.host);
    const rows =
        bare === undefined
            ? []
            : await ctx.db
                  .query("public_check_blocks")
                  .withIndex("byHost", (q) => q.eq("host", bare))
                  .take(10);

    await Promise.all(rows.map((row) => ctx.db.delete("public_check_blocks", row._id)));

    return { removed: rows.length };
});

/** Whether the free check refuses this bare host (`bareHostOf`): asked before any engine run or reuse. */
export const blocked = rlsInternalQuery.input({ host: v.string().max(253) }).query(async ({ args, ctx }): Promise<boolean> => {
    const row = await ctx.db
        .query("public_check_blocks")
        .withIndex("byHost", (q) => q.eq("host", args.host))
        .first();

    return Boolean(row);
});
