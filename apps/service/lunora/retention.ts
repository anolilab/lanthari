/**
 * The nightly retention jobs that start on the root shard (`lunora/crons.ts`).
 *
 * A cron runs on the root shard, which holds no organisation's data: sites, runs and reports live on each organisation's own shard. The
 * root can list the organisations, because the admin projection `saas_organizations` is a `.global()` table (one D1 read), and it
 * reaches a shard with `runAfter(..., { shardKey })`. That is the fan-out: a page of organisations here, one job per organisation on
 * its shard (`runs.pruneOrganization`), and the next page scheduled again until the list is done.
 */
import { internal } from "#lunora/_generated/internal.js";
import { v } from "#lunora/_generated/server.js";

import { requireRoot, ROOT_SHARD } from "./lib/platform-admin.js";
import { rlsInternalMutation } from "./policies/index.js";

/** Organisations one run of `pruneOrganizations` hands on, and tombstones one run of `blankDeletedNames` clears. */
const ORGANIZATION_PAGE = 50;
const TOMBSTONE_BATCH = 100;

/**
 * Starts the history pruning of every organisation that is not deleted: one job on each organisation's shard, a page of organisations
 * at a time. An organisation with nothing to prune finishes its job at once; one with much to prune schedules its own follow-ups.
 */
export const pruneOrganizations = rlsInternalMutation
    .input({ cursor: v.optional(v.union(v.string(), v.null())) })
    .mutation(async ({ args: { cursor }, ctx }): Promise<{ organizations: number }> => {
        requireRoot(ctx);

        // Ordered like the admin list (`saas.listOrganizations`), the one caller of this cursor that runs in production. A row whose
        // `updatedAt` moves while the walk is on (a member joined) may be passed over for one night; the next night reads it again.
        const { continueCursor, isDone, page } = await ctx.db.saas_organizations.findMany({
            cursor: cursor ?? null,
            limit: ORGANIZATION_PAGE,
            orderBy: [{ updatedAt: "desc" }],
            where: { status: { ne: "deleted" } },
        });

        await Promise.all(page.map((organization) => ctx.scheduler.runAfter(0, internal.runs.pruneOrganization, { organizationId: organization.organizationId }, { shardKey: organization.organizationId })));

        if (!isDone && continueCursor !== null) {
            await ctx.scheduler.runAfter(0, internal.retention.pruneOrganizations, { cursor: continueCursor }, { shardKey: ROOT_SHARD });
        }

        return { organizations: page.length };
    });

/**
 * Empties the name of the projection rows of deleted organisations. The deletion keeps the row as a tombstone (its id, slug and plan
 * stay, so a late hook cannot revive it), but the name is the organisation's, and nothing reads it once the organisation is gone. New
 * deletions blank it at once (`saas.syncOrganization`); this takes the name off the rows that were deleted before that.
 */
export const blankDeletedNames = rlsInternalMutation.mutation(async ({ ctx }): Promise<{ blanked: number }> => {
    requireRoot(ctx);

    const { page } = await ctx.db.saas_organizations.findMany({ limit: TOMBSTONE_BATCH, where: { name: { ne: "" }, status: "deleted" } });

    await Promise.all(page.map((organization) => ctx.db.patch("saas_organizations", organization._id, { name: "" })));

    if (page.length === TOMBSTONE_BATCH) {
        await ctx.scheduler.runAfter(0, internal.retention.blankDeletedNames, {}, { shardKey: ROOT_SHARD });
    }

    return { blanked: page.length };
});
