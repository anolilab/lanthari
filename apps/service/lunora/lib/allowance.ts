/**
 * The month's allowance of checks on request, kept as one counter row per organisation and month (`check_allowance`).
 *
 * The run rows alone cannot carry it: removing a site deletes its runs, and so would hand the checks back. The counter is
 * not deleted with a site or its runs, only with the organisation (`privacy.eraseOrganization`).
 */
import type { Doc, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import { isOurFailure } from "./run-failure.js";

export const monthStart = (now: number): number => {
    const date = new Date(now);

    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
};

/** A check on request uses up one of the month's allowance, unless it failed on our side: the person got no report for it and could not have avoided that. */
export const usesAllowance = (run: Doc<"runs">): boolean => run.trigger === "manual" && !(run.state === "failed" && isOurFailure(run.error));

const rowOf = (ctx: QueryCtx | MutationCtx, organizationId: string, month: number) =>
    ctx.db
        .query("check_allowance")
        .withIndex("byOrgMonth", (q) => q.eq("organizationId", organizationId).eq("month", month))
        .first();

/**
 * How many checks on request this organisation has used this month: the larger of the counter and the month's run rows that count.
 * The counter alone would miss the checks started before it existed (the month a deploy lands in); the rows alone lose the checks of
 * a site that was removed. The larger of the two loses neither.
 */
export const usedThisMonth = async (ctx: QueryCtx | MutationCtx, organizationId: string): Promise<number> => {
    const month = monthStart(ctx.now);
    const [row, runs] = await Promise.all([
        rowOf(ctx, organizationId, month),
        ctx.db
            .query("runs")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId).gte("startedAt", month))
            .collect(),
    ]);

    return Math.max(row?.used ?? 0, runs.filter(usesAllowance).length);
};

/** Writes the month's count to the row (creating it, and dropping a few rows of earlier months), unless the row already says as much. */
const store = async (ctx: MutationCtx, organizationId: string, used: number): Promise<void> => {
    const month = monthStart(ctx.now);
    const row = await rowOf(ctx, organizationId, month);

    if (row) {
        if (row.used !== used) {
            await ctx.db.patch("check_allowance", row._id, { used });
        }

        return;
    }

    // The first write of a month: the rows of earlier months are of no use any more, so a few go with each new month's row.
    const old = await ctx.db
        .query("check_allowance")
        .withIndex("byOrgMonth", (q) => q.eq("organizationId", organizationId).lt("month", month))
        .take(3);

    await Promise.all(old.map((stale) => ctx.db.delete("check_allowance", stale._id)));
    await ctx.db.insert("check_allowance", { month, organizationId, used });
};

/** Counts one more check on request, given what `usedThisMonth` read; the counter catches up with the run rows at the same time. */
export const takeOne = async (ctx: MutationCtx, organizationId: string, used: number): Promise<void> => store(ctx, organizationId, used + 1);

/**
 * Makes the counter hold the month's count before run rows are deleted (a removed site's, or the history a plan keeps): the rows of a month that
 * began before the counter existed are the only record of it, and the counter must not be lower than they were.
 */
export const keepCount = async (ctx: MutationCtx, organizationId: string): Promise<void> => store(ctx, organizationId, await usedThisMonth(ctx, organizationId));

/** Gives back the check of a run that failed on our side (`isOurFailure`): it counted when it started, and `usesAllowance` no longer counts it. */
export const giveBack = async (ctx: MutationCtx, run: Doc<"runs">, code: string): Promise<void> => {
    if (run.trigger !== "manual" || !isOurFailure(code)) {
        return;
    }

    const row = await rowOf(ctx, run.organizationId, monthStart(run.startedAt));

    if (row && row.used > 0) {
        await ctx.db.patch("check_allowance", row._id, { used: row.used - 1 });
    }
};
