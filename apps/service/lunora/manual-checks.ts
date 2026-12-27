/**
 * The results of the guided manual accessibility tests: one row per site and WCAG criterion that automation cannot check.
 *
 * - `list` reads a site's results; a result older than twelve months comes back as due.
 * - `record` is a person's statement (pass, fail, not applicable) with an optional note and the page it was tested on. It
 *   is an upsert on the site and criterion; the history is in the activity feed, which holds the criterion and the result
 *   but never the note.
 * - `clearTester` takes a member off the results they recorded, when they leave the organisation.
 *
 * A manual result is never part of a run: it changes no count of the engine.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { Doc, Id, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction, viaOf } from "./authz.js";
import { isDue } from "./lib/manual-checks.js";
import type { ManualResult } from "./lib/manual-checks.js";
import { MANUAL_IDS } from "./lib/manual-criteria.js";
import { orgPlan } from "./lib/org-plan.js";
import { sameOriginPath } from "./lib/site-address.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsMutation, rlsQuery } from "./policies/index.js";

const resultValidator = v.union(v.literal("pass"), v.literal("fail"), v.literal("not-applicable"));

const limiter = dbLimiter({ write: { kind: "token bucket", period: 60_000, rate: 60 } });

/** A site has at most one row per criterion, so this bound is never reached; it only keeps a read bounded. */
const MAX_ROWS = 100;
const CLEAR_BATCH = 100;

const siteOf = async (ctx: QueryCtx, siteId: Id<"sites">, organizationId: string): Promise<Doc<"sites">> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return site;
};

/** One result as the screen and the report read it. */
export interface ManualCheckEntry {
    criterion: string;
    /** Older than twelve months: the result stands, and the criterion is to be tested again. */
    due: boolean;
    note: string | null;
    pagePath: string | null;
    result: ManualResult;
    testedAt: number;
    /** The member who recorded it, like the actor of a triage change; `null` once that member has left the organisation. */
    testerId: string | null;
}

/** `now` is the server's clock for this read, so the screen and the report count what is due by the same time. */
export const list = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<{ entries: ManualCheckEntry[]; now: number }> => {
    const { organizationId } = await requireAction(ctx, "findings.read");

    await siteOf(ctx, siteId, organizationId);

    const rows = await ctx.db
        .query("manual_checks")
        .withIndex("bySiteCriterion", (q) => q.eq("siteId", siteId))
        .take(MAX_ROWS);

    return {
        entries: rows
            .filter((row) => row.organizationId === organizationId)
            .map((row) => ({ criterion: row.criterion, due: isDue(row.testedAt, ctx.now), note: row.note ?? null, pagePath: row.pagePath ?? null, result: row.result, testedAt: row.testedAt, testerId: row.testerId })),
        now: ctx.now,
    };
});

/**
 * Records the result of one criterion on a site, replacing the earlier one, note and page included. Whoever may triage
 * may record, on a plan with the guided tests. Through MCP nothing is recorded: a test is something a person did.
 */
export const record = rlsMutation
    .input({ criterion: v.string().max(16), note: v.optional(v.string().max(500)), pagePath: v.optional(v.string().max(1024)), result: resultValidator, siteId: v.id("sites") })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ result: ManualResult }> => {
        const { organizationId, userId } = await requireAction(ctx, "findings.triage");
        const { via } = await viaOf(ctx);

        if (via === "mcp") {
            throw new LunoraError("FORBIDDEN", "only a person records the result of a manual test");
        }

        if (!MANUAL_IDS.has(args.criterion)) {
            throw new LunoraError("VALIDATION_ERROR", "this criterion has no manual test");
        }

        const site = await siteOf(ctx, args.siteId, organizationId);

        if (!(await orgPlan(ctx, organizationId)).plan.limits.guidedManualTests) {
            throw planLimitError("the guided manual tests are part of the Pro and Agency plans");
        }

        const wanted = args.pagePath?.trim() ?? "";
        const pagePath = wanted === "" ? null : (sameOriginPath(site.address, wanted) ?? null);

        if (wanted !== "" && pagePath === null) {
            throw new LunoraError("VALIDATION_ERROR", "the page must be an address on this site");
        }

        const note = args.note?.trim() ?? "";
        const fields = { note: note === "" ? null : note, pagePath, result: args.result, testedAt: ctx.now, testerId: userId };
        const existing = await ctx.db
            .query("manual_checks")
            .withIndex("bySiteCriterion", (q) => q.eq("siteId", args.siteId).eq("criterion", args.criterion))
            .first();

        if (existing) {
            await ctx.db.patch("manual_checks", existing._id, fields);
        } else {
            await ctx.db.insert("manual_checks", { ...fields, criterion: args.criterion, organizationId, siteId: args.siteId });
        }

        await recordActivity(ctx, {
            action: "manual_check.recorded",
            actorId: userId,
            meta: { criterion: args.criterion, result: args.result },
            organizationId,
            subjectId: String(args.siteId),
            subjectType: "site",
        });
        ctx.log.info("manual_check.recorded", { organizationId, subjectId: String(args.siteId) });

        return { result: args.result };
    });

/**
 * Takes a person off the results they recorded in an organisation they left, were removed from, or lost with their account.
 * A batch at a time, scheduling itself again while there are more. The results stay: they describe the site, not the person.
 */
export const clearTester = rlsInternalMutation.input({ organizationId: v.string(), userId: v.string() }).mutation(async ({ args, ctx }): Promise<{ cleared: number }> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const rows = await ctx.db
        .query("manual_checks")
        .withIndex("byOrgTester", (q) => q.eq("organizationId", args.organizationId).eq("testerId", args.userId))
        .take(CLEAR_BATCH);

    await Promise.all(rows.map((row) => ctx.db.patch("manual_checks", row._id, { testerId: null })));

    if (rows.length === CLEAR_BATCH) {
        await ctx.scheduler.runAfter(0, internal.manual_checks.clearTester, args, { shardKey: args.organizationId });
    }

    return { cleared: rows.length };
});
