/**
 * The rows the change alerts keep per site (`page_facts`, `legal_texts`, `page_changes`): erased with the site, the changes pruned as the
 * plan's history is. A page's facts are never pruned by age: a page the checks read rarely must still be compared with what they last
 * read of it, however long ago. They go when the page leaves the site's page list (`inventory.miss`) and with the site.
 */
import type { Id, MutationCtx } from "#lunora/_generated/server.js";

const DAY_MS = 24 * 3_600_000;
const PRUNE_BATCH = 100;

/**
 * Deletes up to `limit` rows of each of the three tables for a site; returns how many in all, and whether any table gave `limit` (more may
 * be left). For `runs.eraseSiteRuns`, which calls again while that is so.
 */
export const eraseChangeRows = async (ctx: MutationCtx, siteId: Id<"sites">, limit: number): Promise<{ deleted: number; more: boolean }> => {
    const [facts, texts, changes] = await Promise.all([
        ctx.db
            .query("page_facts")
            .withIndex("bySiteKey", (q) => q.eq("siteId", siteId))
            .take(limit),
        ctx.db
            .query("legal_texts")
            .withIndex("bySiteKind", (q) => q.eq("siteId", siteId))
            .take(limit),
        ctx.db
            .query("page_changes")
            .withIndex("bySite", (q) => q.eq("siteId", siteId))
            .take(limit),
    ]);

    await Promise.all([...facts.map((row) => ctx.db.delete("page_facts", row._id)), ...texts.map((row) => ctx.db.delete("legal_texts", row._id)), ...changes.map((row) => ctx.db.delete("page_changes", row._id))]);

    return { deleted: facts.length + texts.length + changes.length, more: facts.length === limit || texts.length === limit || changes.length === limit };
};

/** Drops the changes older than the plan's history, a batch at a time. Says whether the batch was full, so more may be left. */
export const pruneChangeRows = async (ctx: MutationCtx, siteId: Id<"sites">, historyDays: number): Promise<boolean> => {
    const changes = await ctx.db
        .query("page_changes")
        .withIndex("bySite", (q) => q.eq("siteId", siteId).lt("at", ctx.now - historyDays * DAY_MS))
        .take(PRUNE_BATCH);

    await Promise.all(changes.map((row) => ctx.db.delete("page_changes", row._id)));

    return changes.length === PRUNE_BATCH;
};

/** Drops the facts of a page that left the page list: nothing is compared with a page the site no longer has. */
export const dropFactsOf = async (ctx: MutationCtx, siteId: Id<"sites">, key: string): Promise<void> => {
    const row = await ctx.db
        .query("page_facts")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId).eq("key", key))
        .first();

    if (row) {
        await ctx.db.delete("page_facts", row._id);
    }
};
