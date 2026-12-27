/**
 * The draft of the accessibility information of a site (BFSG § 14 with Anlage 3), `lib/statement-draft.ts` has the text.
 *
 * - `get` builds the draft each time from the latest finished check, the manual results and the stored answers. Nothing of the
 *   text is stored. A site with no finished check gets a state saying so, not a draft.
 * - `draft` stores the owner's answers (the only thing kept) and writes `statement.drafted` to the feed: a person made a draft.
 *
 * Needs `statement.draft`, which no MCP client has, and a plan with the draft.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { Doc, Id, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { scopeOf } from "./lib/bfsg-scope.js";
import { anchorOf, judgedOtherSite } from "./lib/findings.js";
import { statementDraftApplies } from "./lib/legal-area.js";
import { readLegalAreaEnabled } from "./lib/legal-area-flags.js";
import { orgPlan } from "./lib/org-plan.js";
import type { ReportView } from "./lib/report.js";
import { readReport } from "./lib/report.js";
import type { StatementAnswers, StatementDraft } from "./lib/statement-draft.js";
import { buildDraft, toText } from "./lib/statement-draft.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsMutation, rlsQuery } from "./policies/index.js";

const limiter = dbLimiter({ write: { kind: "token bucket", period: 60_000, rate: 30 } });

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MANUAL_ROWS = 100;
const MAX_STATES = 500;

/** The axe rules that are failures of a WCAG criterion: what the draft names as a barrier. */
const BARRIER_RULES: ReadonlySet<string> = new Set(["a11y-violation", "a11y-violation-wcag22"]);

/**
 * The accessibility findings about the information page that this draft is for, which the draft does not count as an open
 * observation of the site: that page is missing, has no authority, is not linked, or is found. The page's own axe errors stay.
 */
const INFORMATION_RULES: ReadonlySet<string> = new Set(["a11y-info-page-authority", "a11y-info-page-links", "a11y-info-page-missing", "a11y-info-page-ok"]);

/** Accessibility entries in the report's list of what was not tested that are limits of the method, not of this run. */
const STANDING_RULES: ReadonlySet<string> = new Set(["a11y-closed-regions", "a11y-coverage", "a11y-document-not-tested"]);

export type StatementState =
    | { state: "area" }
    | { state: "no-run" }
    | { state: "plan" }
    | { answers: StatementAnswers | null; draft: StatementDraft | null; runId: string; state: "ready" };

const siteOf = async (ctx: QueryCtx, siteId: Id<"sites">, organizationId: string): Promise<Doc<"sites">> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return site;
};

/** The draft is for a site under German law (§ 14 BFSG with Anlage 3): while the legal area is on, a site of another area gets none. */
const appliesTo = async (ctx: QueryCtx, site: Doc<"sites">): Promise<boolean> => statementDraftApplies(await readLegalAreaEnabled(ctx), site);

/** The site's latest finished check; an accessibility check is always partial, so partial counts as finished. */
const latestFinished = async (ctx: QueryCtx, siteId: Id<"sites">): Promise<Doc<"runs"> | undefined> => {
    const runs = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .order("desc")
        .take(10);

    const site = await ctx.db.get("sites", siteId);

    // A check that judged nothing (its address led to another website), or judged only the pages of another one, is no result to draft from.
    return runs.find((run) => (run.state === "complete" || run.state === "partial") && run.notJudged !== true && (site === null || !judgedOtherSite(run.findings, site.host)));
};

const answersOf = (row: Doc<"statement_answers"> | null): StatementAnswers | null => (row ? { contact: row.contact, date: row.date, description: row.description, serviceName: row.serviceName } : null);

const stored = async (ctx: QueryCtx, siteId: Id<"sites">): Promise<Doc<"statement_answers"> | null> =>
    ctx.db
        .query("statement_answers")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .first();

/** The latest finished check with a report that can be read: what `get` and `draft` both need, so they never disagree. */
const finishedWithReport = async (ctx: QueryCtx, siteId: Id<"sites">, organizationId: string) => {
    const run = await latestFinished(ctx, siteId);
    const stored = run
        ? await ctx.db
              .query("run_reports")
              .withIndex("byRun", (q) => q.eq("runId", run._id))
              .first()
        : null;
    const view = stored && stored.organizationId === organizationId ? readReport(stored.json) : undefined;

    return run && view ? { run, view } : undefined;
};

/** The draft is shown once the owner has given answers, so a first visit shows the form and not a page of placeholders. */
export const get = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<StatementState> => {
    const { organizationId } = await requireAction(ctx, "statement.draft");

    const site = await siteOf(ctx, siteId, organizationId);

    if (!(await orgPlan(ctx, organizationId)).plan.limits.statementDraft) {
        return { state: "plan" };
    }

    if (!(await appliesTo(ctx, site))) {
        return { state: "area" };
    }

    const finished = await finishedWithReport(ctx, siteId, organizationId);

    if (!finished) {
        return { state: "no-run" };
    }

    const { run, view } = finished;

    const row = await stored(ctx, siteId);
    const answers = answersOf(row);

    if (!answers) {
        return { answers, draft: null, runId: String(run._id), state: "ready" };
    }

    return { answers, draft: await draftFrom(ctx, { answers, organizationId, site, view }), runId: String(run._id), state: "ready" };
});

/** The draft built from the owner's answers, the site's manual results and finding states, and the report of its latest finished check. */
const draftFrom = async (ctx: QueryCtx, { answers, organizationId, site, view }: { answers: StatementAnswers; organizationId: string; site: Doc<"sites">; view: ReportView }): Promise<StatementDraft> => {
    const siteId = site._id;
    const [states, manual] = await Promise.all([
        ctx.db
            .query("finding_states")
            .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId))
            .take(MAX_STATES),
        ctx.db
            .query("manual_checks")
            .withIndex("bySiteCriterion", (q) => q.eq("siteId", siteId))
            .take(MAX_MANUAL_ROWS),
    ]);
    const statusOf = new Map(states.filter((entry) => entry.organizationId === organizationId).map((entry) => [entry.anchor, entry.status]));
    const accessibility = view.findings.filter((finding) => finding.group === "accessibility" && finding.state === "found" && !INFORMATION_RULES.has(finding.ruleId));
    const barriers = accessibility.filter((finding) => BARRIER_RULES.has(finding.ruleId));
    const others = accessibility.filter((finding) => !BARRIER_RULES.has(finding.ruleId));
    const status = (anchor: string): string => statusOf.get(anchor) ?? "open";
    // What the check could not do on accessibility. The coverage note and the closed regions are standing limits of the method,
    // and the information page's own checks are not about the site's barriers; the rest is a page or a rule that did not run.
    const gapRules = view.notTested.filter((entry) => entry.group === "accessibility").map((entry) => entry.ruleId);
    const gaps = { documents: gapRules.includes("a11y-document-not-tested"), incomplete: gapRules.some((ruleId) => !STANDING_RULES.has(ruleId) && !ruleId.startsWith("a11y-info-page-")) };

    return buildDraft({
        answers,
        gaps,
        barriers: barriers.filter((finding) => status(anchorOf(finding)) === "open").map((finding) => finding.title),
        ignored: accessibility.filter((finding) => status(anchorOf(finding)) === "ignored").length,
        manual: manual.filter((entry) => entry.organizationId === organizationId),
        now: ctx.now,
        pagesChecked: view.pagesChecked,
        review: others.filter((finding) => status(anchorOf(finding)) === "open").length,
        rulesVersion: view.rulesVersion,
        // The site's setting as it stands now, not as it was at the check: the draft is the owner's text.
        scope: scopeOf(site),
        scannedOn: view.scannedOn,
    });
};

/**
 * The text of a site's draft as `get` builds it, for the organisation's data export: whatever the plan, and `undefined` when the
 * site's area has no draft, the owner gave no answers, or no finished check has a report to draft from.
 */
export const statementTextFor = async (ctx: QueryCtx, site: Doc<"sites">, organizationId: string): Promise<string | undefined> => {
    const answers = answersOf(await stored(ctx, site._id));
    const finished = answers && (await appliesTo(ctx, site)) ? await finishedWithReport(ctx, site._id, organizationId) : undefined;

    return answers && finished ? toText(await draftFrom(ctx, { answers, organizationId, site, view: finished.view })) : undefined;
};

/** Stores the owner's answers for a site and records that a draft was made. A site with no finished check has nothing to draft from. */
export const draft = rlsMutation
    .input({
        contact: v.string().max(300),
        date: v.string().max(10),
        description: v.string().max(1000),
        serviceName: v.string().max(120),
        siteId: v.id("sites"),
    })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ runId: string }> => {
        const { organizationId, userId } = await requireAction(ctx, "statement.draft");

        const site = await siteOf(ctx, args.siteId, organizationId);

        if (!(await orgPlan(ctx, organizationId)).plan.limits.statementDraft) {
            throw planLimitError("the draft of the accessibility information is part of the Pro and Agency plans");
        }

        if (!(await appliesTo(ctx, site))) {
            throw new LunoraError("UNPROCESSABLE", "the draft of the accessibility information (BFSG § 14, Anlage 3) is for sites under German law");
        }

        if (args.date !== "" && !ISO_DAY.test(args.date)) {
            throw new LunoraError("VALIDATION_ERROR", "the date must be a day as YYYY-MM-DD");
        }

        const finished = await finishedWithReport(ctx, args.siteId, organizationId);

        if (!finished) {
            throw new LunoraError("UNPROCESSABLE", "the site has no finished check to draft from");
        }

        const { run } = finished;

        const fields = { contact: args.contact.trim(), date: args.date, description: args.description.trim(), serviceName: args.serviceName.trim(), updatedAt: ctx.now };
        const existing = await stored(ctx, args.siteId);

        if (existing) {
            await ctx.db.patch("statement_answers", existing._id, fields);
        } else {
            await ctx.db.insert("statement_answers", { ...fields, organizationId, siteId: args.siteId });
        }

        await recordActivity(ctx, { action: "statement.drafted", actorId: userId, meta: { runId: String(run._id) }, organizationId, subjectId: String(args.siteId), subjectType: "site" });
        ctx.log.info("statement.drafted", { organizationId, subjectId: String(args.siteId) });

        return { runId: String(run._id) };
    });
