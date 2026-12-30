/**
 * The organisation's activity feed beyond what a person does (plan 016): the events the system raises. Rows hold ids,
 * counts and codes only, never an address; `actorId` is `"system"`, and the panel words them without a name.
 */
import { LunoraError } from "@lunora/errors";

import type { Doc, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { FEED } from "./lib/activity-feed.js";
import { can } from "./lib/permissions.js";
import { rlsInternalMutation, rlsQuery } from "./policies/index.js";
import { recordActivity } from "./saas/index.js";

/**
 * Records a system event on the organisation's own shard. Internal: called from actions (an alert sent) and, for a
 * failed payment, scheduled from the root shard with `{ shardKey: organizationId }`.
 */
export const recordSystem = rlsInternalMutation
    .input({
        action: v.union(v.literal("alert.sent"), v.literal("payment.failed"), v.literal("referral.commission"), v.literal("referral.paid"), v.literal("referral.signup"), v.literal("report.mailed")),
        /** `referral.commission` and `referral.paid`: the amount in minor units; a refund is negative. */
        amountMinor: v.optional(v.number()),
        /** `alert.sent` to a channel instead of the mail: which kind of channel. */
        channel: v.optional(v.union(v.literal("discord"), v.literal("googlechat"), v.literal("slack"), v.literal("teams"), v.literal("telegram"), v.literal("webhook"))),
        /** `alert.sent`: which alert. */
        kind: v.optional(v.union(v.literal("failed"), v.literal("findings"), v.literal("result"))),
        /** `report.mailed`: the month the report covers. */
        month: v.optional(v.string()),
        organizationId: v.string(),
        /** `alert.sent`, `report.mailed`: how many people got it; never who. */
        recipients: v.optional(v.number()),
        runId: v.optional(v.string()),
        /** `alert.sent`: the site the alert was about. */
        siteId: v.optional(v.string()),
    })
    .mutation(async ({ args: { action, amountMinor, channel, kind, month, organizationId, recipients, runId, siteId }, ctx }): Promise<null> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "the entry belongs on the organization's own shard");
        }

        await recordActivity(ctx, {
            action,
            actorId: "system",
            meta: { ...(amountMinor === undefined ? {} : { amountMinor }), ...(channel === undefined ? {} : { channel }), ...(kind === undefined ? {} : { kind }), ...(month === undefined ? {} : { month }), ...(recipients === undefined ? {} : { recipients }), ...(runId === undefined ? {} : { runId }) },
            organizationId,
            ...(siteId === undefined ? { subjectType: "billing" } : { subjectId: siteId, subjectType: "site" }),
        });

        return null;
    });

/** A feed entry as the panel shows it. `actorId` is a user id or `"system"`; the client words the action. */
export interface FeedEntry {
    _id: string;
    action: string;
    actorId: string;
    createdAt: number;
    meta: Record<string, unknown>;
    subjectId?: string;
    subjectType: string;
}

const PAGE = 50;
/** How far back a site's or a run's feed looks: their entries are a share of the organisation's. */
const SCAN = 400;

/** The row as `orgRole` may see it, or undefined when it may not. */
const visible = (row: Doc<"saas_activity">, orgRole: string | undefined): FeedEntry | undefined => {
    const rule = FEED[row.action];

    if (rule === undefined || !can(orgRole, rule.needs)) {
        return undefined;
    }

    const stored = (row.meta ?? {}) as Record<string, unknown>;

    return {
        _id: String(row._id),
        action: row.action,
        actorId: row.actorId,
        createdAt: row.createdAt,
        meta: Object.fromEntries(rule.meta.filter((key) => key in stored).map((key) => [key, stored[key]])),
        ...(row.subjectId === undefined ? {} : { subjectId: row.subjectId }),
        subjectType: row.subjectType,
    };
};

/** The organisation's latest rows before `before`, newest first, as far as `orgRole` may see them. */
const rowsOf = async (ctx: QueryCtx, organizationId: string, orgRole: string | undefined, take: number, before?: number): Promise<FeedEntry[]> => {
    const rows = await ctx.db
        .query("saas_activity")
        .withIndex("byOrgCreatedAt", (q) => (before === undefined ? q.eq("organizationId", organizationId) : q.eq("organizationId", organizationId).lt("createdAt", before)))
        .order("desc")
        .take(take);
    return rows.map((row) => visible(row, orgRole)).filter((entry): entry is FeedEntry => entry !== undefined);
};

/** The organisation's feed, 50 at a time: pass the last entry's `createdAt` as `before` for the next page. */
export const forOrganization = rlsQuery.input({ before: v.optional(v.number()) }).query(async ({ args: { before }, ctx }): Promise<{ entries: FeedEntry[]; next?: number }> => {
    const { organizationId, orgRole } = await requireAction(ctx, "activity.read");
    const entries = await rowsOf(ctx, organizationId, orgRole, PAGE, before);
    const last = entries.at(-1);

    return entries.length === PAGE && last ? { entries, next: last.createdAt } : { entries };
});

/** What happened on one site: its entries among the organisation's latest, newest first. */
export const forSite = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<FeedEntry[]> => {
    const { organizationId, orgRole } = await requireAction(ctx, "activity.read");
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return (await rowsOf(ctx, organizationId, orgRole, SCAN)).filter((entry) => entry.subjectId === String(siteId)).slice(0, PAGE);
});

/** A run's summary for the panel: its counts and diff, and the entries that name it (started, finished, alerts). */
export const forRun = rlsQuery.input({ runId: v.id("runs") }).query(
    async ({ args: { runId }, ctx }): Promise<{ entries: FeedEntry[]; summary: { counts?: Doc<"runs">["counts"]; fixed: number; new: number; notTested: number; state: string } }> => {
        const { organizationId, orgRole } = await requireAction(ctx, "activity.read");
        const run = await ctx.db.get("runs", runId);

        if (!run || run.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "run not found");
        }

        const entries = (await rowsOf(ctx, organizationId, orgRole, SCAN)).filter(
            (entry) => entry.meta["runId"] === String(runId) || (entry.action === "run.started" && entry.subjectId === String(run.siteId) && Math.abs(entry.createdAt - run.startedAt) < 5000),
        );

        return {
            entries: entries.slice(0, PAGE),
            summary: { counts: run.counts, fixed: run.diff?.fixed.length ?? 0, new: run.diff?.new.length ?? 0, notTested: run.notTested ?? 0, state: run.state },
        };
    },
);
