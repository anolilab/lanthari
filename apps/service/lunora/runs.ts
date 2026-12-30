/**
 * Runs: one check of one site, started by the schedule or by a person ("check now").
 *
 * The chain per verified, active site is one pending scheduled job (`runs.scheduled`) that creates the next run and
 * schedules the one after; pausing, a lost proof or a plan downgrade ends the chain, resuming restarts it.
 * (A root cron cannot list another shard's sites, so the sites schedule themselves on their own shard.)
 *
 * A run executes in `execute`: engine port → report → `finish`. A run that cannot reach the engine is stored as failed
 * with a fixed code. A report with anything not tested is stored as `partial`, never as clean.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx, Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { internalAction, v } from "#lunora/_generated/server.js";

import { hasChannel } from "./alert-channels.js";
import { requireAction, viaOf } from "./authz.js";
import { clientNameOf, clientNames } from "./client-records.js";
import { brandingFor } from "./branding.js";
import type { Branding } from "./lib/logo.js";
import { ignoredAnchors, MAX_STATES, reconcileFindings } from "./findings.js";
import type { EngineInventory, EnginePageFacts } from "./lib/engine.js";
import { parseLinkReport } from "./lib/engine.js";
import { eraseChangeRows, pruneChangeRows } from "./lib/change-rows.js";
import type { LinkRotation } from "./lib/link-list.js";
import { callHttpEngine, EngineError } from "./lib/engine.js";
import { isVisitDue, VISIT_TERMS_VERSION, VISITED_TOKENS } from "./lib/crawler-visit.js";
import { acceptedTerms } from "./terms-acceptance.js";
import { readEngineLink, warmEngine } from "./lib/engine-link.js";
import { appBaseUrl, readEnv } from "./lib/env.js";
import { isShareUser, SHARE_USER_PREFIX } from "./lib/share-token.js";
import type { EngineReport, Settled } from "./lib/findings.js";
import { agentRulesNotJudged, aiRulesNotRun, rulesWithoutFacts, unjudgedSiblings } from "./lib/rule-families.js";
import { anchorOf, atLeast, gaps, isElsewhereReport, isProbeRule, listedAddress, parseEngineReport, untestedProbe } from "./lib/findings.js";
import type { ShotsBucket } from "./lib/shots.js";
import { SHOT_ID } from "./lib/shot-image.js";
import { erasePrefix, runPrefix, scheduleShotErase, shotKey, shotsBucketOf, storeRunShots } from "./lib/shots.js";
import { storeRunEvidence } from "./lib/evidence-store.js";
import { batchFor, eraseRecord, markScanned, readBatches } from "./lib/a11y-rotation.js";
import { giveBack, keepCount, takeOne, usedThisMonth } from "./lib/allowance.js";
import { applyBfsgScope, scopeOf } from "./lib/bfsg-scope.js";
import type { LegalArea } from "./lib/legal-area.js";
import { areaOf, euTargetOf, resolveLegalArea } from "./lib/legal-area.js";
import { readLegalAreaFlags } from "./lib/legal-area-flags.js";
import { reportWithCarried } from "./lib/carried.js";
import { isRunCursor, RUNS_PAGE_MAX, runsLimit } from "./lib/run-history.js";
import { csvFilename, findingsCsv } from "./lib/csv-findings.js";
import { keptHistoryDays, NIGHTLY_HISTORY_PRUNE_FROM_MS } from "./lib/billing.js";
import { countEvent, countFromAction } from "./lib/count-event.js";
import { errorCodeOf } from "./lib/failure.js";
import { isOurFailure } from "./lib/run-failure.js";
import { ensureEnforced } from "./lib/enforce.js";
import { checkHeaderForRun, withoutCheckHeader } from "./lib/check-header-run.js";
import { loginForRun, noticeLoginPaused } from "./lib/login-run.js";
import { applyLinkReport, eraseLinkRows, linkRotationFor } from "./lib/link-list.js";
import { eraseRows, MAX_STORED_ADDRESS, markRead, rotationFor } from "./lib/page-list.js";
import { pageKey } from "./lib/page-key.js";
import { scannedPagesOf, settleSite } from "./lib/settle-site.js";
import { orgPlan } from "./lib/org-plan.js";
import { readReport } from "./lib/report.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { wantsResultMail } from "./result-mails.js";
import { a11yRotationOf } from "./plans.js";
import type { Cadence } from "./plans.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";

/** Manual checks per caller per minute, beside the plan's monthly budget: a burst guard, not the allowance. */
const startLimiter = dbLimiter({ start: { kind: "token bucket", period: 60_000, rate: 10 } });

const CADENCE_MS: Record<Cadence, number> = { daily: 24 * 3_600_000, monthly: 30 * 24 * 3_600_000, weekly: 7 * 24 * 3_600_000 };
/** A run still "running" after this long is dead (the batches take at most about four minutes, the engine call two). */
const STALE_MS = 15 * 60_000;
/** Pages written, or marked missed, in one mutation of a discovery. */
const INVENTORY_BATCH = 200;
const INVENTORY_ERASE_BATCH = 200;
/** Runs of one site a pruning pass deletes; a full batch says more may be left. */
const PRUNE_RUNS = 50;
/** Pages of a check's facts taken in by one mutation. */
const FACT_BATCH = 50;
const CHANGE_ERASE_BATCH = 100;

const planFor = async (ctx: QueryCtx | MutationCtx, organizationId: string) => (await orgPlan(ctx, organizationId)).plan;

/**
 * (Re)starts the chain for a site: cancels the pending job and schedules the next run `delayMs` from now.
 * Called when a site becomes verified and active, resumes, or changes cadence.
 */
export const scheduleNext = async (ctx: MutationCtx, site: Doc<"sites">, delayMs: number): Promise<void> => {
    if (typeof site.scheduledJobId === "string") {
        await ctx.scheduler.cancel(site.scheduledJobId);
    }

    const jobId = await ctx.scheduler.runAfter(delayMs, internal.runs.scheduled, { organizationId: site.organizationId, siteId: site._id }, { shardKey: site.organizationId });

    await ctx.db.patch("sites", site._id, { nextRunAt: ctx.now + delayMs, scheduledJobId: jobId });
};

export const cancelSchedule = async (ctx: MutationCtx, site: Doc<"sites">): Promise<void> => {
    if (typeof site.scheduledJobId === "string") {
        await ctx.scheduler.cancel(site.scheduledJobId);
        await ctx.db.patch("sites", site._id, { nextRunAt: null, scheduledJobId: null });
    }
};

export const cadenceMs = (cadence: Cadence): number => CADENCE_MS[cadence];

/**
 * When a site that is (re)activated is next due: right away only if it was never checked (`scheduleActive` gives it its turn), otherwise
 * a full cadence after its last run. Pausing and resuming must not be a way to get unlimited checks.
 */
const dueIn = (site: Doc<"sites">, now: number): number => (site.lastRun === undefined ? 0 : Math.max(0, site.lastRun.at + CADENCE_MS[site.cadence] - now));

/** The time between the first checks of two sites of one organisation: longer than a check takes at most (under three minutes when it was measured on one site). */
const FIRST_CHECK_GAP_MS = 3 * 60_000;

/**
 * When a site that was never checked starts its first check: at once, or a gap after the latest first check of the organisation's other
 * sites. The checks of all organisations share one engine, and proving 25 sites in a row would start 25 checks in it. This spaces one
 * organisation's first checks only; it is no limit for the engine as a whole.
 */
export const firstCheckIn = (others: ReadonlyArray<Pick<Doc<"sites">, "firstCheckAt">>, now: number): number =>
    Math.max(0, ...others.map((other) => (other.firstCheckAt === undefined ? 0 : other.firstCheckAt + FIRST_CHECK_GAP_MS - now)));

/**
 * Starts the chain of a site that became active: its first check in its turn, or the next one by its cadence. A site that was due already
 * and never checked (paused before its first check ran) takes a new turn.
 */
export const scheduleActive = async (ctx: MutationCtx, site: Doc<"sites">): Promise<void> => {
    if (site.lastRun !== undefined) {
        await scheduleNext(ctx, site, dueIn(site, ctx.now));

        return;
    }

    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", site.organizationId))
        .collect();
    const delay = firstCheckIn(sites.filter((other) => other._id !== site._id), ctx.now);

    await ctx.db.patch("sites", site._id, { firstCheckAt: ctx.now + delay });
    await scheduleNext(ctx, site, delay);
};

/** Marks a run that never finished as failed, so it does not block the site for ever. */
const reapStale = async (ctx: MutationCtx, siteId: Id<"sites">): Promise<boolean> => {
    const recent = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .order("desc")
        .take(3);
    const running = recent.filter((run) => run.state === "running");
    const stale = running.filter((run) => ctx.now - run.startedAt > STALE_MS);

    // Each stale run was `running` a moment ago and is `failed` from here on, so one that is reaped is counted once. A mutation that schedules other jobs
    // counts itself (`lib/count-event.ts`): `scheduled` always schedules the next run, and `start` schedules the check or throws and rolls this back.
    await Promise.all(
        stale.map(async (run) => {
            await ctx.db.patch("runs", run._id, { error: "timeout", finishedAt: ctx.now, state: "failed" });
            await countEvent(ctx, "check_failed");
        }),
    );

    return stale.length < running.length;
};

/** The kill switch: set `KILL_SWITCH=1` and no new run starts. Stored data stays readable. */
const killed = async (ctx: { env?: Record<string, unknown> | undefined }): Promise<boolean> => (await readEnv(ctx, "KILL_SWITCH")) === "1";

const createRun = async (ctx: MutationCtx, site: Doc<"sites">, trigger: "manual" | "schedule"): Promise<Id<"runs"> | undefined> => {
    if ((await killed(ctx)) || (await reapStale(ctx, site._id))) {
        return undefined;
    }

    const runId = await ctx.db.insert("runs", {
        findings: [],
        organizationId: site.organizationId,
        siteId: site._id,
        siteVerified: site.verification.state === "verified",
        startedAt: ctx.now,
        state: "running",
        trigger,
    });

    // The container may be asleep: it starts while the job is scheduled and picked up, not when the job first calls it.
    warmEngine(ctx, "runs");
    await ctx.scheduler.runAfter(0, internal.runs.execute, { organizationId: site.organizationId, runId }, { shardKey: site.organizationId });

    return runId;
};

/** Deletes a run and its stored report, the report first. */
const deleteRun = async (ctx: MutationCtx, run: Doc<"runs">): Promise<void> => {
    const report = await ctx.db
        .query("run_reports")
        .withIndex("byRun", (q) => q.eq("runId", run._id))
        .first();

    if (report) {
        await ctx.db.delete("run_reports", report._id);
    }

    await ctx.db.delete("runs", run._id);
};

/** Deletes one batch of a removed site's runs and reports, and schedules itself again while any are left. */
export const eraseSiteRuns = rlsInternalMutation.input({ organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<{ deleted: number }> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    // The site's triage states go with it: they name findings of a site that no longer exists.
    const [batch, states, claims, manual, statements, optOuts] = await Promise.all([
        ctx.db
            .query("runs")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId))
            .take(50),
        ctx.db
            .query("finding_states")
            .withIndex("bySiteAnchor", (q) => q.eq("siteId", args.siteId))
            .take(50),
        ctx.db
            .query("client_reports")
            .withIndex("bySiteMonth", (q) => q.eq("siteId", args.siteId))
            .take(50),
        ctx.db
            .query("manual_checks")
            .withIndex("bySiteCriterion", (q) => q.eq("siteId", args.siteId))
            .take(50),
        ctx.db
            .query("statement_answers")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId))
            .take(50),
        ctx.db
            .query("report_opt_outs")
            .withIndex("bySiteUser", (q) => q.eq("siteId", args.siteId))
            .take(50),
    ]);

    const ownRuns = batch.filter((run) => run.organizationId === args.organizationId);

    // The month's checks on request are counted from these rows until the counter holds them: it must, before they go.
    if (ownRuns.length > 0) {
        await keepCount(ctx, args.organizationId);
    }

    await Promise.all(ownRuns.map((run) => deleteRun(ctx, run)));
    // The runs' pictures are in the bucket, which a mutation cannot reach: a job deletes them.
    await scheduleShotErase(ctx, args.organizationId, ownRuns.map((run) => runPrefix(args.organizationId, String(run._id))));
    await Promise.all(manual.filter((row) => row.organizationId === args.organizationId).map((row) => ctx.db.delete("manual_checks", row._id)));
    await Promise.all(statements.filter((row) => row.organizationId === args.organizationId).map((row) => ctx.db.delete("statement_answers", row._id)));
    await Promise.all(states.filter((row) => row.organizationId === args.organizationId).map((row) => ctx.db.delete("finding_states", row._id)));

    await Promise.all(claims.filter((row) => row.organizationId === args.organizationId).map((row) => ctx.db.delete("client_reports", row._id)));
    await Promise.all(optOuts.filter((row) => row.organizationId === args.organizationId).map((row) => ctx.db.delete("report_opt_outs", row._id)));

    // The site's page list goes with it, in larger batches: a site may hold ten thousand pages.
    const [pages, links, changes, a11y] = await Promise.all([eraseRows(ctx, args.siteId, INVENTORY_ERASE_BATCH), eraseLinkRows(ctx, args.siteId, INVENTORY_ERASE_BATCH), eraseChangeRows(ctx, args.siteId, CHANGE_ERASE_BATCH), eraseRecord(ctx, args.siteId, INVENTORY_ERASE_BATCH)]);

    if (batch.length === 50 || states.length === 50 || claims.length === 50 || optOuts.length === 50 || manual.length === 50 || statements.length === 50 || pages === INVENTORY_ERASE_BATCH || links === INVENTORY_ERASE_BATCH || a11y === INVENTORY_ERASE_BATCH || changes.more) {
        await ctx.scheduler.runAfter(0, internal.runs.eraseSiteRuns, args, { shardKey: args.organizationId });
    }

    return { deleted: batch.length + states.length + claims.length + optOuts.length + manual.length + statements.length + pages + links + a11y + changes.deleted };
});

/** The site's newest finished run (complete or partial): the one the next check compares with. Reads wider windows of the newest runs until one is found. */
const newestFinishedRun = async (ctx: MutationCtx, siteId: Id<"sites">): Promise<Doc<"runs"> | undefined> => {
    for (let size = 20; ; size *= 4) {
        // eslint-disable-next-line no-await-in-loop -- a wider window only when the newer runs all failed or are still running
        const recent = await ctx.db
            .query("runs")
            .withIndex("bySite", (q) => q.eq("siteId", siteId))
            .order("desc")
            .take(size);
        const found = recent.find((run) => run.state === "complete" || run.state === "partial");

        if (found !== undefined || recent.length < size) {
            return found;
        }
    }
};

/**
 * Deletes a site's runs (and their stored reports) older than `historyDays`: the plan's history, or the longer one of a downgrade still inside its grace (`keptHistoryDays`).
 * Two runs stay whatever their age: the one `sites.lastRun` points at, and the newest finished one, which the next check compares with.
 */
const pruneHistory = async (ctx: MutationCtx, organizationId: string, siteId: Id<"sites">, historyDays: number): Promise<boolean> => {
    const cutoff = ctx.now - historyDays * 24 * 3_600_000;
    const found = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", siteId).lt("startedAt", cutoff))
        .take(PRUNE_RUNS);
    // Looked up only when something is old enough to go, and only the first of them can be the newest finished run.
    const keep = new Set<string>();

    if (found.length > 0) {
        const [site, newest] = await Promise.all([ctx.db.get("sites", siteId), newestFinishedRun(ctx, siteId)]);

        for (const id of [site?.lastRun?.runId, newest?._id]) {
            if (id !== undefined) {
                keep.add(String(id));
            }
        }
    }

    const old = found.filter((run) => !keep.has(String(run._id)));

    // A plan that keeps less than a month of history (Free: 30 days) would otherwise drop runs of the month's count.
    if (old.length > 0) {
        await keepCount(ctx, organizationId);
    }

    await Promise.all(old.map((run) => deleteRun(ctx, run)));
    await scheduleShotErase(ctx, organizationId, old.map((run) => runPrefix(organizationId, String(run._id))));
    // The changes found go with the history the plan keeps, and the facts of pages no check has read for a long time.
    const moreChanges = await pruneChangeRows(ctx, siteId, historyDays);

    return found.length === PRUNE_RUNS || moreChanges;
};

/** Sites one `pruneOrganization` run goes through. */
const PRUNE_SITES = 5;

/**
 * The nightly retention of one organisation's history, on its own shard (`retention.pruneOrganizations` starts it for every organisation).
 * A check prunes its own site when it finishes, which a site that is paused, or that nothing checks any more, never does: after a downgrade
 * its runs would stay for good. This walks every site, paused ones included, and applies what the plan keeps now, with the grace of a recent
 * downgrade (`keptHistoryDays`: nothing inside a hold is deleted). The plan is enforced first, as a finishing check does, so a trial that
 * ended without its job having run has its hold recorded before anything is deleted. A few sites at a time; it schedules itself again
 * while a site still has old runs or sites are left, so one night's work is bounded per run. It does nothing before
 * `NIGHTLY_HISTORY_PRUNE_FROM_MS`.
 */
export const pruneOrganization = rlsInternalMutation
    .input({ after: v.optional(v.string()), organizationId: v.string() })
    .mutation(async ({ args: { after, organizationId }, ctx }): Promise<{ more: boolean; sites: number }> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        // Until then an organisation that fell to a smaller plan before the grace was recorded would lose history with none (`NIGHTLY_HISTORY_PRUNE_FROM_MS`).
        if (ctx.now < NIGHTLY_HISTORY_PRUNE_FROM_MS) {
            return { more: false, sites: 0 };
        }

        await ensureEnforced(ctx, organizationId, cancelSchedule);

        const { plan, row } = await orgPlan(ctx, organizationId);
        const historyDays = keptHistoryDays(plan.limits.historyDays, row?.historyHolds, ctx.now);
        const sites = await ctx.db
            .query("sites")
            .withIndex("byOrgHost", (q) => (after === undefined ? q.eq("organizationId", organizationId) : q.eq("organizationId", organizationId).gt("host", after)))
            .take(PRUNE_SITES);
        let resumeAfter: string | undefined = sites.length === PRUNE_SITES ? sites.at(-1)?.host : undefined;
        let more = sites.length === PRUNE_SITES;

        for (const [index, site] of sites.entries()) {
            // eslint-disable-next-line no-await-in-loop -- one site's batch after the other, so a run's writes stay small
            if (await pruneHistory(ctx, organizationId, site._id, historyDays)) {
                // This site still has old rows: the next run starts at it again, and the sites behind it wait for that run.
                resumeAfter = sites[index - 1]?.host ?? after;
                more = true;
                break;
            }
        }

        if (more) {
            await ctx.scheduler.runAfter(0, internal.runs.pruneOrganization, { organizationId, ...(resumeAfter === undefined ? {} : { after: resumeAfter }) }, { shardKey: organizationId });
        }

        return { more, sites: sites.length };
    });

/**
 * A site's newest runs: 30 unless `limit` (a whole number from 1; one above 100 is cut to 100) asks for more. `before` goes back from there:
 * the start time of the oldest run already seen (`startedAt`), so the runs that began earlier come next, and walking on reaches every run the
 * plan still keeps, however many (a daily Agency site: 730).
 */
export const list = rlsQuery
    .input({ before: v.optional(v.number()), limit: v.optional(v.number()), siteId: v.id("sites") })
    .query(async ({ args: { before, limit, siteId }, ctx }): Promise<Doc<"runs">[]> => {
        const { organizationId } = await requireAction(ctx, "runs.read");
        const take = runsLimit(limit);

        if (take === null) {
            throw new LunoraError("VALIDATION_ERROR", `limit: a whole number from 1 to ${RUNS_PAGE_MAX}`);
        }

        if (before !== undefined && !isRunCursor(before)) {
            throw new LunoraError("VALIDATION_ERROR", "before: the start time of a run");
        }

        const site = await ctx.db.get("sites", siteId);

        if (!site || site.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "site not found");
        }

        return ctx.db
            .query("runs")
            .withIndex("bySite", (q) => (before === undefined ? q.eq("siteId", siteId) : q.eq("siteId", siteId).lt("startedAt", before)))
            .order("desc")
            .take(take);
    });

/**
 * One run with its stored report JSON (the report view reads it). With `withCarried` the report also holds the findings carried
 * over from earlier checks, marked as such: what an agent reading the site's state needs.
 */
export const get = rlsQuery.input({ runId: v.id("runs"), withCarried: v.optional(v.boolean()), withReport: v.optional(v.boolean()) }).query(async ({ args: { runId, withCarried, withReport }, ctx }): Promise<{ report: string | null; run: Doc<"runs"> }> => {
    const { organizationId } = await requireAction(ctx, "runs.read");
    const run = await ctx.db.get("runs", runId);

    if (!run || run.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "run not found");
    }

    if (withReport === false) {
        return { report: null, run };
    }

    const report = await ctx.db
        .query("run_reports")
        .withIndex("byRun", (q) => q.eq("runId", runId))
        .first();

    return { report: report === null ? null : withCarried === true ? await reportWithCarried(ctx, run, report.json) : report.json, run };
});

/** The JSON export of a stored run: the report as it is stored, with the findings carried over from earlier checks; every plan has it. */
export const exportReport = rlsQuery.input({ runId: v.id("runs") }).query(async ({ args: { runId }, ctx }): Promise<{ filename: string; json: string }> => {
    const { organizationId } = await requireAction(ctx, "runs.export");
    const plan = await planFor(ctx, organizationId);

    if (!plan.limits.reportExport) {
        throw planLimitError("report export is part of the Pro and Agency plans");
    }

    const run = await ctx.db.get("runs", runId);
    const report = run && run.organizationId === organizationId ? await ctx.db.query("run_reports").withIndex("byRun", (q) => q.eq("runId", runId)).first() : null;

    if (!run || !report) {
        throw new LunoraError("NOT_FOUND", "run not found");
    }

    const site = await ctx.db.get("sites", run.siteId);

    // lunora-advisor-exempt nondeterministic_query_mutation -- the date is built from the stored run, not the clock
    return { filename: `${site?.host ?? "report"}-${new Date(run.startedAt).toISOString().slice(0, 10)}.json`, json: await reportWithCarried(ctx, run, report.json) };
});

/**
 * The findings of a stored run as a CSV file (German Excel opens it as it is), under the same plan gate as the JSON export.
 * The header and the words follow the site's report language; each row links to the finding in the report.
 */
export const exportCsv = rlsQuery.input({ runId: v.id("runs") }).query(async ({ args: { runId }, ctx }): Promise<{ csv: string; filename: string }> => {
    const { organizationId } = await requireAction(ctx, "runs.export");

    if (!(await planFor(ctx, organizationId)).limits.reportExport) {
        throw planLimitError("report export is part of the Pro and Agency plans");
    }

    const run = await ctx.db.get("runs", runId);
    const stored = run && run.organizationId === organizationId ? await ctx.db.query("run_reports").withIndex("byRun", (q) => q.eq("runId", runId)).first() : null;
    // The file lists the findings carried over from earlier checks too, as the observations do.
    const report = run && stored ? readReport(await reportWithCarried(ctx, run, stored.json)) : undefined;
    const site = run ? await ctx.db.get("sites", run.siteId) : null;

    if (!run || !report || !site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "run not found");
    }

    const states = await ctx.db
        .query("finding_states")
        .withIndex("bySiteAnchor", (q) => q.eq("siteId", site._id))
        .take(MAX_STATES);
    const stateOf = new Map(states.filter((row) => row.organizationId === organizationId).map((row) => [row.anchor, row]));
    const baseUrl = await appBaseUrl(ctx);
    const names = await clientNames(ctx, organizationId);
    const csv = findingsCsv(
        site.language,
        baseUrl,
        report.findings.map((finding) => {
            const state = stateOf.get(anchorOf(finding));

            return { clientName: clientNameOf(site, names), finding, runId: String(runId), siteId: String(site._id), siteName: site.name, status: state?.status, verifiedAt: state?.verifiedAt };
        }),
    );

    // lunora-advisor-exempt nondeterministic_query_mutation -- the date is built from the stored run, not the clock
    return { csv, filename: csvFilename(site.host, new Date(run.startedAt).toISOString().slice(0, 10)) };
});

/** Whether this organisation's plan has share links and the run exists. Internal: `sharing.share` checks the role first. */
export const shareAllowed = rlsInternalQuery.input({ organizationId: v.string(), runId: v.id("runs") }).query(async ({ args: { organizationId, runId }, ctx }): Promise<boolean> => {
    const run = await ctx.db.get("runs", runId);

    return run !== null && run.organizationId === organizationId && (await planFor(ctx, organizationId)).limits.whiteLabel;
});

/**
 * The report a share link opens. Callable only by the pseudo user a valid share token resolves to
 * (`x-share-token`, see `lib/share-token.ts`), and only for the run that token names, in the shard it names.
 */
export const sharedReport = rlsQuery.query(async ({ ctx }): Promise<{ branding: Branding | null; report: string; siteName: string } | null> => {
    const { userId } = ctx.auth;
    const identity = (await ctx.auth.getIdentity()) as { activeOrganizationId?: string } | null;
    const organizationId = identity?.activeOrganizationId;

    if (!isShareUser(userId) || organizationId === undefined || ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "not a share link");
    }

    const runId = String(userId).slice(SHARE_USER_PREFIX.length) as Id<"runs">;
    const run = await ctx.db.get("runs", runId);

    if (!run || run.organizationId !== organizationId || (await planFor(ctx, organizationId)).limits.whiteLabel === false) {
        return null;
    }

    const [report, site] = await Promise.all([ctx.db.query("run_reports").withIndex("byRun", (q) => q.eq("runId", runId)).first(), ctx.db.get("sites", run.siteId)]);

    return report && site ? { branding: await brandingFor(ctx, organizationId), report: await reportWithCarried(ctx, run, report.json), siteName: site.name } : null;
});

/**
 * The bucket key of a picture of a run's finding, for a signed-in member who may read runs (`runs.shots`). The organisation comes from the caller's
 * verified claim, the run must be that organisation's, and the id must be the shape `lib/shots.ts` writes: nothing the caller sends is part of the key
 * but that id, so no other organisation's or run's picture can be named. The route (`/report-shots`) reads the object and answers it.
 */
export const shotAccess = rlsQuery.input({ id: v.string(), runId: v.id("runs") }).query(async ({ args: { id, runId }, ctx }): Promise<string> => {
    const { organizationId } = await requireAction(ctx, "runs.shots");
    const run = await ctx.db.get("runs", runId);

    if (!run || run.organizationId !== organizationId || !SHOT_ID.test(id)) {
        throw new LunoraError("NOT_FOUND", "picture not found");
    }

    return shotKey(organizationId, String(runId), id);
});

/**
 * The same for a share link: callable only by the pseudo user a valid share token resolves to, for the run that token names and no other, and while the
 * organisation's plan has share links, as `sharedReport` is.
 */
export const sharedShotAccess = rlsQuery.input({ id: v.string() }).query(async ({ args: { id }, ctx }): Promise<string | null> => {
    const { userId } = ctx.auth;
    const identity = (await ctx.auth.getIdentity()) as { activeOrganizationId?: string } | null;
    const organizationId = identity?.activeOrganizationId;

    if (!isShareUser(userId) || organizationId === undefined || ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "not a share link");
    }

    const runId = String(userId).slice(SHARE_USER_PREFIX.length) as Id<"runs">;
    const run = await ctx.db.get("runs", runId);

    if (!run || run.organizationId !== organizationId || !SHOT_ID.test(id) || (await planFor(ctx, organizationId)).limits.whiteLabel === false) {
        return null;
    }

    return shotKey(organizationId, String(runId), id);
});

/** How many "check now" runs are left this month, for the button. */
export const budget = rlsQuery.query(async ({ ctx }): Promise<{ limit: number; used: number }> => {
    const { organizationId } = await requireAction(ctx, "runs.read");
    const [plan, used] = await Promise.all([planFor(ctx, organizationId), usedThisMonth(ctx, organizationId)]);

    return { limit: plan.limits.manualChecksPerMonth, used };
});

export const start = rlsMutation
    .input({ siteId: v.id("sites") })
    .use(rateLimit(startLimiter, "start", { key: byCaller }))
    .mutation(async ({ args: { siteId }, ctx }): Promise<Id<"runs">> => {
        const { organizationId, userId } = await requireAction(ctx, "runs.start");
        const site = await ctx.db.get("sites", siteId);

        if (!site || site.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "site not found");
        }

        if (site.verification.state !== "verified") {
            throw new LunoraError("UNPROCESSABLE", "verify the domain before the site is checked");
        }

        if (await killed(ctx)) {
            throw new LunoraError("UNPROCESSABLE", "checks are paused for maintenance");
        }

        const [plan, used] = await Promise.all([planFor(ctx, organizationId), usedThisMonth(ctx, organizationId)]);

        if (used >= plan.limits.manualChecksPerMonth) {
            throw planLimitError(`the plan allows ${plan.limits.manualChecksPerMonth} checks on request a month`);
        }

        const runId = await createRun(ctx, site, "manual");

        if (runId === undefined) {
            throw new LunoraError("CONFLICT", "a check of this site is already running");
        }

        await takeOne(ctx, organizationId, used);
        await recordActivity(ctx, {
            action: "run.started",
            actorId: userId,
            meta: await viaOf(ctx),
            organizationId,
            subjectId: String(siteId),
            subjectType: "site",
        });
        ctx.log.info("run.started", { organizationId, subjectId: String(siteId) });

        return runId;
    });

/** Fired by the scheduler on the site's shard: start the next run and schedule the one after. Ends the chain for a site that cannot be checked. */
export const scheduled = rlsInternalMutation.input({ organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args: { organizationId, siteId }, ctx }): Promise<null> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    // A trial that ended without its job pauses the sites it no longer covers here, before another run starts for one of them.
    await ensureEnforced(ctx, organizationId, cancelSchedule);

    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId || site.paused || site.verification.state !== "verified") {
        if (site) {
            await ctx.db.patch("sites", siteId, { nextRunAt: null, scheduledJobId: null });
        }

        return null;
    }

    await createRun(ctx, site, "schedule");
    await scheduleNext(ctx, site, CADENCE_MS[site.cadence]);

    return null;
});

export interface RunTarget {
    /** The pages of the accessibility rotation this check reads in batches before its own scan: the ones tried longest ago, by the plan. None for a plan that reads none beyond the sample. */
    a11y: string[];
    /** Pages to read in full in all, by the plan. */
    budget: number;
    /** Whose law the owner says binds the site (`lib/legal-area.ts`), when it is not Germany: the engine leaves out the rules that do not apply in it. Missing for a German site. */
    legalArea?: LegalArea;
    /** The owner's statement for a Swiss site that it is offered to people in the EU or observes them. Missing unless the site is Swiss and made it. */
    euTarget?: true;
    /** Addresses the owner named for the imprint or the privacy policy; missing when none is set. */
    legalPageUrls?: { imprint?: string; privacy?: string } | undefined;
    /** The links the site's list holds, for the check to ask in turn and to carry. */
    links: LinkRotation;
    locale: "de" | "en";
    origin: string;
    pinned: string[];
    /** The pages never read, then the ones read longest ago. */
    rotation: string[];
    /** Whether the site's ownership is proven: only a verified site's check takes pictures of its pages. */
    isVerified: boolean;
    siteId: Id<"sites">;
    /** When the run started: it names the discovery that updates the page list. */
    startedAt: number;
    state: string;
}

export const runTarget = rlsInternalQuery.input({ organizationId: v.string(), runId: v.id("runs") }).query(async ({ args: { organizationId, runId }, ctx }): Promise<RunTarget | null> => {
    const run = await ctx.db.get("runs", runId);

    if (!run || run.organizationId !== organizationId) {
        return null;
    }

    const site = await ctx.db.get("sites", run.siteId);

    if (!site) {
        return null;
    }

    const [pages, plan] = await Promise.all([
        ctx.db
            .query("site_pages")
            .withIndex("bySite", (q) => q.eq("siteId", site._id))
            .collect(),
        planFor(ctx, organizationId),
    ]);
    const budget = plan.limits.pagesPerCheck;

    const [rotation, links, a11y] = await Promise.all([rotationFor(ctx, site._id, budget), linkRotationFor(ctx, site._id), batchFor(ctx, site._id, site.address, a11yRotationOf(plan.limits))]);

    const legalPageUrls = site.legalPageUrls;

    return {
        a11y,
        budget,
        ...(areaOf(site) === "de" ? {} : { legalArea: areaOf(site) }),
        ...(areaOf(site) === "ch" && euTargetOf(site) ? { euTarget: true as const } : {}),
        isVerified: site.verification.state === "verified",
        ...(legalPageUrls !== undefined && (legalPageUrls.imprint !== undefined || legalPageUrls.privacy !== undefined) && { legalPageUrls }),
        links,
        locale: site.language,
        origin: site.address,
        pinned: pages.map((page) => page.path),
        rotation,
        siteId: site._id,
        startedAt: run.startedAt,
        state: run.state,
    };
});

/** The state of a run, or null when the run or its site is gone (as `runTarget` answers): what `dropUnclaimedShots` asks, without the plan and the rotation `runTarget` reads. */
export const runState = rlsInternalQuery.input({ organizationId: v.string(), runId: v.id("runs") }).query(async ({ args: { organizationId, runId }, ctx }): Promise<string | null> => {
    const run = await ctx.db.get("runs", runId);

    return !run || run.organizationId !== organizationId || !(await ctx.db.get("sites", run.siteId)) ? null : run.state;
});

/** The pages of a discovery as a short fingerprint: the same list, in whatever order, gives the same one. */
const fingerprintOf = async (entries: ReadonlyArray<readonly [string, { lastmod?: string; section: string }]>): Promise<string> => {
    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    const lines = entries.map(([key, entry]) => `${key}\t${entry.section}\t${entry.lastmod ?? ""}`).sort();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines.join("\n")));

    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

/**
 * Stores what the engine found of a site's page list. The action holds the pages the discovery listed; the rows are read once, and
 * only the pages that are new, changed or were waiting to be dropped are written, and the pages the list left out are marked. A
 * discovery that lists what the last one did, with no page waiting, reads and writes no row. A failure here never fails the check;
 * the list is only a little behind until the next one.
 */
const storeInventory = async (ctx: ActionCtx, organizationId: string, siteId: Id<"sites">, at: number, inventory: EngineInventory): Promise<void> => {
    try {
        const entries = [...new Map(inventory.urls.filter((entry) => entry.url.length <= MAX_STORED_ADDRESS).map((entry) => [pageKey(entry.url), entry] as const)).entries()];
        const isWhole = !inventory.truncated && inventory.source === "sitemap";
        const opened = await ctx.runMutation(internal.inventory.begin, { at, isWhole, organizationId, siteId });
        const fingerprint = await fingerprintOf(entries);

        if (opened.fingerprint !== fingerprint || opened.missed > 0) {
            const rows = new Map<string, { lastmod: string | null; missed: boolean; section: string }>();
            let after: string | undefined;

            do {
                // eslint-disable-next-line no-await-in-loop -- each page of rows starts after the last key of the one before
                const page = await ctx.runQuery(internal.inventory.snapshot, { after, organizationId, siteId });

                for (const row of page.rows) {
                    rows.set(row.key, row);
                }

                after = page.last ?? undefined;
            } while (after !== undefined);

            const changed = entries
                .filter(([key, entry]) => {
                    const row = rows.get(key);

                    return row === undefined || row.missed || row.section !== entry.section || (entry.lastmod !== undefined && entry.lastmod !== row.lastmod);
                })
                .map(([, entry]) => entry);
            const listed = new Set(entries.map(([key]) => key));
            const missing = isWhole ? [...rows.keys()].filter((key) => !listed.has(key)) : [];

            // The batches change the same site document (its counts), so they go one after the other; the rows within one are written together.
            for (let from = 0; from < changed.length; from += INVENTORY_BATCH) {
                // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- see above
                await ctx.runMutation(internal.inventory.record, { discovery: opened.discovery, entries: changed.slice(from, from + INVENTORY_BATCH), organizationId, siteId });
            }

            for (let from = 0; from < missing.length; from += INVENTORY_BATCH) {
                // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- see above
                await ctx.runMutation(internal.inventory.miss, { discovery: opened.discovery, keys: missing.slice(from, from + INVENTORY_BATCH), organizationId, siteId });
            }
        }

        await ctx.runMutation(internal.inventory.close, { at, fingerprint, isCut: inventory.truncated, known: inventory.urls.length, organizationId, siteId, source: inventory.source });
    } catch (error) {
        // The check goes on without a fresh list, but the failure must not be silent.
        ctx.log.error("inventory.store_failed", { error: errorCodeOf(error), organizationId, subjectId: String(siteId) });
    }
};

/**
 * Stores what the engine said the pages it read say of themselves, and finds what changed since the check before. Done before the run is
 * finished, so `finish` knows whether the check has changes to alert. A failure here never fails the check: what could not be recorded is
 * not compared, and the pages keep the facts they had.
 */
const storeFacts = async (ctx: ActionCtx, organizationId: string, siteId: Id<"sites">, runId: Id<"runs">, facts: EnginePageFacts): Promise<void> => {
    try {
        for (let from = 0; from < facts.pages.length; from += FACT_BATCH) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- batches go one after the other
            await ctx.runMutation(internal.changes.record, { organizationId, pages: facts.pages.slice(from, from + FACT_BATCH), runId, siteId, version: facts.version });
        }

        if (facts.texts.length > 0) {
            await ctx.runMutation(internal.changes.recordTexts, { organizationId, runId, siteId, texts: facts.texts, version: facts.version });
        }
    } catch (error) {
        // The check goes on without them, but change monitoring silently missing a run must be visible.
        ctx.log.error("changes.store_failed", { error: errorCodeOf(error), organizationId, runId: String(runId), subjectId: String(siteId) });
    }
};

/**
 * Deletes the pictures a check stored for a run that did not take them as its own: the run is gone, or it ended without a report. Not when the run is
 * complete or partial: then another delivery of the same job finished it first, the report that is stored names pictures under the same keys, and they stay.
 */
const dropUnclaimedShots = async (ctx: ActionCtx, bucket: ShotsBucket, organizationId: string, runId: Id<"runs">): Promise<void> => {
    const state = await ctx.runQuery(internal.runs.runState, { organizationId, runId });

    if (state !== "complete" && state !== "partial") {
        const prefix = runPrefix(organizationId, String(runId));
        const done = await erasePrefix(bucket, prefix);

        // The bucket erred, or there were more than one go deletes: the job that retries owns what is left, as for a run that is deleted.
        if (done.more) {
            await ctx.scheduler.runAfter(done.failed ? 60_000 : 0, internal.shots.erase, { organizationId, prefixes: [prefix] }, { shardKey: organizationId });
        }
    }
};

/**
 * Decides, for a check of a verified site that is about to call the engine, whether the visit under AI crawlers' names is made now, and records the decision in the same mutation (`lib/crawler-visit.ts`). It
 * reads the site and patches it, so two checks that start together cannot both find the visit due: the first writes the claim, the second reads it. The claim is written before the engine is called, and that is
 * the point: a check that fails after the visit, or one that is still running when the next starts, cannot cause a second visit within the 30 days. The stored result is returned either way, for the row.
 */
export const claimCrawlerVisit = rlsInternalMutation.input({ organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<{ claim?: number; last?: NonNullable<Doc<"sites">["crawlerVisit"]>["last"] }> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const site = await ctx.db.get("sites", args.siteId);

    if (!site || site.organizationId !== args.organizationId || site.verification.state !== "verified") {
        return {};
    }

    const kept = site.crawlerVisit;

    if (!isVisitDue(kept, ctx.now)) {
        return { last: kept?.last };
    }

    const accepted = await acceptedTerms(ctx, args.organizationId);

    // The dates sort as text. Without the agreement the earlier terms go on, and they know no such visit.
    if (accepted === null || accepted < VISIT_TERMS_VERSION) {
        return { last: kept?.last };
    }

    await ctx.db.patch("sites", args.siteId, { crawlerVisit: { claimedAt: ctx.now, ...(kept?.last === undefined ? {} : { last: kept.last }) } });

    return { claim: ctx.now, last: kept?.last };
});

export const execute = internalAction.input({ organizationId: v.string(), runId: v.id("runs") }).action(async ({ args: { organizationId, runId }, ctx }): Promise<null> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const target = await ctx.runQuery(internal.runs.runTarget, { organizationId, runId });

    // Removed, or already finished by an earlier delivery of this job.
    if (target === null || target.state !== "running") {
        return null;
    }

    // The pictures of this check: asked for only on a verified site and only where a bucket is bound to keep them in (`lib/shots.ts`).
    const bucket = target.isVerified ? await shotsBucketOf(ctx) : undefined;
    // Whether pictures may be in the bucket under this run: from the moment they are stored, a failure must delete them.
    let mayHoldShots = false;
    // The claim of the visit under AI crawlers' names this run made (`claimCrawlerVisit`): a failure that proves no visit was made gives it back.
    let crawlerClaim: number | undefined;

    try {
        const { fetch: engineFetch, secret: engineSecret, url: engineUrl } = await readEngineLink(ctx, "runs");
        // The site's stored login, opened here for this request alone: it holds the password, goes into the engine call's body, and is not kept.
        const login = await loginForRun(ctx, organizationId, String(target.siteId), { isDevelopment: import.meta.env.DEV, secret: engineSecret, url: engineUrl });
        // The site's secret check header, for a verified site's check alone (the condition of `exposedFiles`): opened here for this run's requests, not kept, and not made by the run.
        const checkHeader = target.isVerified ? await checkHeaderForRun(ctx, organizationId, String(target.siteId), { isDevelopment: import.meta.env.DEV, secret: engineSecret, url: engineUrl }) : undefined;
        // The rotation's pages are scanned in batches first, and the check takes what they came to: one that failed leaves its pages unscanned and the check goes on.
        const read = target.a11y.length === 0 ? undefined : await readBatches(engineFetch, { addresses: target.a11y, baseUrl: engineUrl, ...(checkHeader === undefined ? {} : { checkHeader }), origin: target.origin, screenshots: bucket !== undefined, secret: engineSecret });

        if (read !== undefined && read.unanswered.length > 0) {
            ctx.log.error("a11y.batch_unanswered", { organizationId, pages: read.unanswered.length, runId: String(runId), subjectId: String(target.siteId) });
        }

        // An answer that quotes the header's value is cleaned before anything of it is joined, stored or shown; the pictures are bytes, only their page and selector are text.
        const cleaned = <T>(value: T): T => withoutCheckHeader(value, checkHeader, (code) => ctx.log.warn(code, { subjectId: String(target.siteId) }));
        const batches = read === undefined ? undefined : { ...read, pages: cleaned(read.pages), shots: read.shots.map((shot) => ({ ...shot, ...cleaned({ page: shot.page, selector: shot.selector }) })) };
        // With the switch off every site is checked as a German one, whatever was stored; a country's rules run only for a site of that country with its flag on.
        const { area: legalArea, areaRules, euTarget } = resolveLegalArea(target, await readLegalAreaFlags(ctx));
        // The visit under AI crawlers' names: decided and recorded here, before the engine is called (`claimCrawlerVisit`), for a verified site's check only.
        const visit = target.isVerified ? await ctx.runMutation(internal.runs.claimCrawlerVisit, { organizationId, siteId: target.siteId }) : undefined;

        crawlerClaim = visit?.claim;
        const answered = await callHttpEngine(engineFetch, engineUrl, { a11yPages: batches?.pages, areaRules, budget: target.budget, ...(checkHeader === undefined ? {} : { checkHeader }), ...(visit === undefined || (visit.claim === undefined && visit.last === undefined) ? {} : { crawlerVisit: { ...(visit.claim === undefined ? {} : { due: { at: visit.claim } }), ...(visit.last === undefined ? {} : { last: visit.last }) } }), euTarget, legalArea, ...(target.legalPageUrls === undefined ? {} : { legalPageUrls: target.legalPageUrls }), links: target.links, locale: target.locale, ...(login === undefined ? {} : { login }), ...(target.isVerified ? { exposedFiles: true } : {}), origin: target.origin, pinned: target.pinned, rotation: target.rotation, ...(bucket === undefined ? {} : { evidence: true, screenshots: true }) }, engineSecret);
        const { shots: answeredShots, ...answeredText } = answered;
        const output = { ...cleaned(answeredText), ...(answeredShots === undefined ? {} : { shots: answeredShots.map((shot) => ({ ...shot, ...cleaned({ page: shot.page, selector: shot.selector }) })) }) };
        // The pictures go into the bucket before the report is stored, which then names them; at most 30 of 150 KB for the run, the sample's and the batches' together.
        // The batches' were read before the sample's check and are held in memory until now, so nothing of theirs is in the bucket for a check that fails.
        mayHoldShots = bucket !== undefined;

        const { failed: shotsFailed, planned: shotsPlanned, report: pictured } = await storeRunShots(bucket, { organizationId, runId }, output.report, output.shots, batches?.shots ?? []);

        if (shotsFailed > 0) {
            ctx.log.error("shots.store_failed", { failed: shotsFailed, organizationId, planned: shotsPlanned, runId: String(runId), subjectId: String(target.siteId) });
        }

        if (bucket !== undefined && output.evidence !== undefined) {
            const evidenceStored = await storeRunEvidence(bucket, { organizationId, runId }, output.evidence);
            const evidenceFailed = output.evidence.length - evidenceStored;

            if (evidenceFailed > 0) {
                ctx.log.error("evidence.store_failed", { failed: evidenceFailed, organizationId, planned: output.evidence.length, runId: String(runId), subjectId: String(target.siteId) });
            }
        }

        // What the login came to is kept for the screen, a code only. A login that was skipped made no attempt, so nothing changes.
        if (login !== undefined && "credentials" in login && output.login !== undefined) {
            const recorded = await ctx.runMutation(internal.site_logins.recordResult, { organizationId, result: output.login, siteId: target.siteId });

            // Two failed logins in a row: the step is paused, and the owners are told, once.
            if (recorded.paused) {
                await noticeLoginPaused(ctx, { host: new URL(target.origin).hostname, organizationId, siteId: String(target.siteId) });
            }
        }

        if (output.inventory) {
            await storeInventory(ctx, organizationId, target.siteId, target.startedAt, output.inventory);
        }

        if (output.pageFacts) {
            await storeFacts(ctx, organizationId, target.siteId, runId, output.pageFacts);
        }

        const ended = await ctx.runMutation(internal.runs.finish, {
            ...(visit?.claim === undefined ? {} : { crawlerClaim: visit.claim }),
            ...(output.crawlerVisit === undefined ? {} : { crawlerOutcomes: output.crawlerVisit }),
            a11y: batches === undefined ? undefined : { attempted: batches.attempted, failed: batches.failed, unanswered: batches.unanswered },
            organizationId,
            pages: output.inventory === undefined ? undefined : { ...(output.inventory.a11yScanned !== undefined && { a11yScanned: output.inventory.a11yScanned }), attempted: output.inventory.attempted, judged: output.inventory.judged, known: output.inventory.urls.length, read: output.inventory.read, ruleJudged: output.inventory.ruleJudged, source: output.inventory.source, truncated: output.inventory.truncated },
            links: output.links === undefined ? undefined : JSON.stringify(output.links),
            report: JSON.stringify(pictured),
            runId,
        });

        // Counted here, by the action, after the mutation committed: only a run that really left `running` is counted, so a delivery that found it ended counts nothing.
        // A count that cannot be handed on is logged and dropped inside `countFromAction`; it cannot reach the cleanup below or the `catch`.
        if (ended !== null) {
            await countFromAction(ctx, ended ? "check_finished" : "check_failed");
        }

        // The run was deleted while it was running (its site or organisation was removed, and the job that erases its pictures has already run), or its report was refused: the pictures are named by no report.
        if (bucket !== undefined && ended !== true) {
            await dropUnclaimedShots(ctx, bucket, organizationId, runId);
        }
    } catch (error) {
        const code = error instanceof EngineError ? error.code : "engine_error";

        if (!(error instanceof EngineError) || isOurFailure(code)) {
            ctx.log.error("run.internal_failed", { code, error: errorCodeOf(error), organizationId, runId: String(runId) });
        }

        try {
            if (await ctx.runMutation(internal.runs.fail, { code, organizationId, runId, ...(crawlerClaim !== undefined && NO_VISIT_CODES.has(code) ? { crawlerClaim } : {}) })) {
                await countFromAction(ctx, "check_failed");
            }
        } finally {
            // Whatever became of `fail`, the pictures this delivery stored are not left in the bucket: a retry would find the run no longer `running` and skip them.
            if (bucket !== undefined && mayHoldShots) {
                await dropUnclaimedShots(ctx, bucket, organizationId, runId).catch(() => undefined);
            }
        }
    }

    return null;
});

/** What the engine said of the pages a check read: the ones it could judge, and how many the site has. Missing for a check made without a page list. */
const pagesValidator = v.object({ a11yScanned: v.optional(v.array(v.string())), attempted: v.array(v.string()), judged: v.array(v.string()), known: v.number(), read: v.array(v.string()), ruleJudged: v.optional(v.record(v.string(), v.array(v.string()))), source: v.union(v.literal("sitemap"), v.literal("links")), truncated: v.boolean() });

/** The pages a check read and the ones it chose but did not reach, as the report counts them. */
const pageCountsOf = (report: EngineReport, known: number | undefined): { known: number; notReached: number; read: number } | undefined => {
    const counts = report["pages"];

    if (typeof counts !== "object" || counts === null) {
        return undefined;
    }

    const { notReached, read } = counts as { notReached?: unknown; read?: unknown };

    return typeof read === "number" && typeof notReached === "number" ? { known: known ?? (counts as { known?: number }).known ?? read, notReached, read } : undefined;
};

/** A stored finding as the run keeps it. */
const toDoc = (finding: Settled["findings"][number]): Doc<"runs">["findings"][number] => {
    const { lastSeenRunId, ...rest } = finding;

    return { ...rest, ...(lastSeenRunId === undefined ? {} : { lastSeenRunId: lastSeenRunId as Id<"runs"> }) };
};

/** How many changes a check recorded, up to a cap. */
const changesFound = async (ctx: MutationCtx, runId: Id<"runs">): Promise<number> =>
    (
        await ctx.db
            .query("page_changes")
            .withIndex("byRun", (q) => q.eq("runId", runId))
            .take(1000)
    ).length;

/**
 * Persists a check: the settlement of `settleSite` (what is new, fixed, carried), the run, its report, the page list and the finding states.
 * Says what became of the run, so the caller can delete what it kept for it (the pictures) and count the check (`lib/count-event.ts`): `true` (stored),
 * `false` (its report was refused and the run is failed now) or `null` (the run is gone or finished already, and nothing changed).
 * Not a string union, on purpose: an action started before a deploy may call the next deploy's mutation, and the old code tests the result as a boolean
 * (`!isFinished` drops the pictures), so both outcomes that are not "stored" must read as falsy there.
 */
export type RunEnd = boolean | null;

/** The codes of a run that failed before the engine could have visited anything: it was not configured, refused the request, or could not read the site's start page. A failure with any other code keeps its claim. */
const NO_VISIT_CODES: ReadonlySet<string> = new Set(["engine_refused", "engine_unconfigured", "site_unreachable"]);

/**
 * What a check that claimed the visit (`claimCrawlerVisit`) makes of the claim. With outcomes: the visit is stored, with the time of the claim (the service's own, never the engine's). Without: the
 * engine made no visit (an engine from before it, no time left, robots.txt unreadable, the ledger had stopped the site), so the claim is given back and the next check asks again; the stored result stays.
 * Only a claim that is still the site's own is touched, so a later claim is never undone. A check that fails (`fail`) keeps its claim: it may have made the visit.
 */
const settleCrawlerVisit = async (ctx: MutationCtx, siteId: Id<"sites">, claim: number | undefined, outcomes: ReadonlyArray<{ crawler: (typeof VISITED_TOKENS)[number]; outcome: "let-in" | "not-asked" | "turned-away" | "unjudged" }> | undefined): Promise<void> => {
    if (claim === undefined) {
        return;
    }

    const site = await ctx.db.get("sites", siteId);

    if (!site || site.crawlerVisit?.claimedAt !== claim) {
        return;
    }

    if (outcomes !== undefined && outcomes.length > 0) {
        await ctx.db.patch("sites", siteId, { crawlerVisit: { claimedAt: claim, last: { at: claim, outcomes: [...outcomes] } } });

        return;
    }

    // Given back: the time of the result before this claim, or the epoch when there was none (a patch cannot unset a field, and a claim at 0 is always due).
    const { last } = site.crawlerVisit;

    await ctx.db.patch("sites", siteId, { crawlerVisit: last === undefined ? { claimedAt: 0 } : { claimedAt: last.at, last } });
};

const a11yBatchesValidator = v.object({ attempted: v.array(v.string()), failed: v.array(v.string()), unanswered: v.array(v.string()) });

/** The outcome of the visit for each crawler, as `finish` takes it (an action started before a deploy sends none: the argument is optional). */
const crawlerOutcomesValidator = v.array(v.object({ crawler: v.union(v.literal("OAI-SearchBot"), v.literal("PerplexityBot")), outcome: v.union(v.literal("let-in"), v.literal("not-asked"), v.literal("turned-away"), v.literal("unjudged")) }));

export const finish = rlsInternalMutation.input({ a11y: v.optional(a11yBatchesValidator), crawlerClaim: v.optional(v.number()), crawlerOutcomes: v.optional(crawlerOutcomesValidator), a11yAttempted: v.optional(v.array(v.string())), a11yFailed: v.optional(v.array(v.string())), a11yUnanswered: v.optional(v.array(v.string())), links: v.optional(v.string()), organizationId: v.string(), pages: v.optional(pagesValidator), report: v.string(), runId: v.id("runs") }).mutation(async ({ args, ctx }): Promise<RunEnd> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const run = await ctx.db.get("runs", args.runId);

    if (!run || run.organizationId !== args.organizationId || run.state !== "running") {
        return null;
    }

    const raw = parseEngineReport(JSON.parse(args.report));

    if (raw === undefined) {
        await ctx.db.patch("runs", args.runId, { error: "engine_bad_response", finishedAt: ctx.now, state: "failed" });
        await giveBack(ctx, run, "engine_bad_response");

        return false;
    }

    // A trial that ended without its job is enforced here, so the downgrade's grace starts before this check prunes anything.
    await ensureEnforced(ctx, args.organizationId, cancelSchedule);

    await settleCrawlerVisit(ctx, run.siteId, args.crawlerClaim, args.crawlerOutcomes);

    // The one place the site's BFSG answer weighs the accessibility findings: what is settled, counted, alerted and stored below is the mapped report.
    const site = await ctx.db.get("sites", run.siteId);
    const report = site ? applyBfsgScope(raw, scopeOf(site), site.language) : raw;
    const json = report === raw ? args.report : JSON.stringify(report);
    const [settlement, { plan, row: settings }] = await Promise.all([settleSite(ctx, run, report, args.pages), orgPlan(ctx, args.organizationId)]);
    const { counts, own, previous } = settlement;
    // The pages this check tried move to the back of the rotation; the ones it read for the first time make their new findings news from a new page.
    const firstReadKeys = args.pages === undefined || !site ? new Set<string>() : await markRead(ctx, site, args.runId, args.pages.attempted, args.pages.read);
    // The accessibility pages this check scanned (the engine says which, only when its browser scan ran) go into the rotation's record after the settlement has read it.
    const a11yScanned = scannedPagesOf(args.pages);
    // The batches as one value. The three arrays are what an action that started before this version sends: accepted for one release, then removed.
    const batches = args.a11y ?? { attempted: args.a11yAttempted ?? [], failed: args.a11yFailed ?? [], unanswered: args.a11yUnanswered ?? [] };

    // Pages of a batch that got no answer move to the back of the rotation whether or not the browser scan ran, so a refused batch cannot lead the next one again.
    if (site && (a11yScanned !== undefined || batches.unanswered.length > 0)) {
        const openPlaces = new Set(settlement.findings.flatMap((finding) => (finding.places ?? []).map((place) => pageKey(place))));

        await markScanned(ctx, site, { ...batches, openPlaces, record: settlement.a11yRecord, scanned: a11yScanned, size: a11yRotationOf(plan.limits).size });
    }

    // What the link check asked and found goes into the site's link list, so the next check asks for the ones asked longest ago.
    const linkReport = args.links === undefined ? undefined : parseLinkReport(JSON.parse(args.links));

    if (site && linkReport !== undefined) {
        await applyLinkReport(ctx, site, linkReport);
    }
    const firstRead = settlement.diff.new.filter((key) => {
        const address = listedAddress(own.find((finding) => finding.key === key) ?? { page: undefined });

        return address !== undefined && firstReadKeys.has(pageKey(address));
    });
    const diff = { ...settlement.diff, ...(firstRead.length > 0 && { firstRead }) };
    const missing = gaps(report);
    const partialReasons = [...new Set(missing.map((entry) => entry.reason))].slice(0, 5);
    const state = missing.length > 0 ? "partial" : "complete";
    const notJudged = isElsewhereReport(report);
    const pages = pageCountsOf(report, args.pages?.known);

    // None of these depend on another's result.
    await Promise.all([
        ctx.db.patch("runs", args.runId, {
            ...(a11yScanned === undefined ? {} : { a11yScanned: new Set(a11yScanned.map((address) => pageKey(address))).size }),
            counts,
            diff,
            // What the site shows after this check: its findings of the pages read, and the earlier ones of the pages not read again.
            findings: settlement.findings.map((finding) => toDoc(finding)),
            finishedAt: ctx.now,
            ...(notJudged && { notJudged }),
            notTested: missing.length,
            ...(pages === undefined ? {} : { pages }),
            pagesChecked: report.pagesChecked,
            partialReasons,
            rulesVersion: report.rulesVersion,
            state,
        }),
        ctx.db.insert("run_reports", { createdAt: ctx.now, json, organizationId: args.organizationId, runId: args.runId, siteId: run.siteId }),
        ctx.db.patch("sites", run.siteId, { lastRun: { at: run.startedAt, counts, newCount: diff.new.length, ...(notJudged && { notJudged }), partial: state === "partial", runId: args.runId, state } }),
        // System events carry no person. Counts and ids only: the feed says what happened, the run holds the findings.
        recordActivity(ctx, {
            action: "run.finished",
            actorId: "system",
            meta: { counts, newCount: diff.new.length, ...(notJudged && { notJudged }), notTested: missing.length, ...(pages === undefined ? {} : { pagesKnown: pages.known, pagesRead: pages.read }), runId: String(args.runId), state },
            organizationId: args.organizationId,
            subjectId: String(run.siteId),
            subjectType: "site",
        }),
    ]);
    await reconcileFindings(ctx, {
        finishedAt: ctx.now,
        // The probe's rules are judged address by address (`unreadProbeKeys`): a finding about an address it judged is gone, whichever other address of its family it could not read.
        notTestedRuleIds: new Set([...missing.filter((entry) => !isProbeRule(entry.ruleId)).map((entry) => entry.ruleId), ...unjudgedSiblings(missing.map((entry) => entry.ruleId), own.map((finding) => finding.ruleId), rulesWithoutFacts(report.notTested)), ...aiRulesNotRun(report), ...agentRulesNotJudged(report.notTested)]),
        untestedProbe: untestedProbe(report.notTested),
        organizationId: args.organizationId,
        ruleOf: new Map(own.map((finding) => [finding.key, finding.ruleId])),
        runId: args.runId,
        settlement: { ...settlement, diff },
        siteId: run.siteId,
    });

    // The pages this check found changed (`lunora/changes.ts`), recorded before the run was finished: they are alerted though they are no finding.
    const changedPages = site && plan.limits.alerts ? await changesFound(ctx, args.runId) : 0;

    if (changedPages > 0) {
        await recordActivity(ctx, { action: "page.changed", actorId: "system", meta: { count: changedPages, runId: String(args.runId) }, organizationId: args.organizationId, subjectId: String(run.siteId), subjectType: "site" });
    }

    // One message per check, whatever it holds: a first run is the baseline, not news, and a rules-version change may show findings the site
    // did not just get, so neither alerts its findings; the changed pages are alerted either way.
    if (site && plan.limits.alerts && (site.recipients.length > 0 || (await hasChannel(ctx, args.organizationId, String(run.siteId))))) {
        const ignored = previous && !diff.rulesChanged && diff.new.length > 0 ? await ignoredAnchors(ctx, args.organizationId, run.siteId) : new Set<string>();
        const fresh = new Set(previous && !diff.rulesChanged ? diff.new.filter((key) => !ignored.has(key)) : []);

        if (changedPages > 0 || own.some((finding) => fresh.has(finding.key) && atLeast(finding.severity, site.minAlertSeverity))) {
            await ctx.queues.alertQueue.send({ kind: "findings", organizationId: args.organizationId, runId: String(args.runId), siteId: String(run.siteId) });
        }
    }

    // The first check is the baseline the person has just seen, and a check that judged nothing has no result to tell.
    if (site && previous && !notJudged && wantsResultMail(run, site, plan.limits)) {
        await ctx.queues.alertQueue.send({ kind: "result", organizationId: args.organizationId, runId: String(args.runId), siteId: String(run.siteId) });
    }

    await pruneHistory(ctx, args.organizationId, run.siteId, keptHistoryDays(plan.limits.historyDays, settings?.historyHolds, ctx.now));

    return true;
});

/** Fails a run that is still `running`. Says whether it did (false: gone or ended already), so the action that called it counts the failure once. */
export const fail = rlsInternalMutation.input({ code: v.string(), crawlerClaim: v.optional(v.number()), organizationId: v.string(), runId: v.id("runs") }).mutation(async ({ args, ctx }): Promise<boolean> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const run = await ctx.db.get("runs", args.runId);

    if (!run || run.organizationId !== args.organizationId || run.state !== "running") {
        return false;
    }

    // A failure that proves no visit was made gives the claim back; any other failure keeps it, as the engine may have made the visit before it failed.
    await settleCrawlerVisit(ctx, run.siteId, args.crawlerClaim, undefined);

    const before = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", run.siteId))
        .order("desc")
        .take(3);
    const previous = before.find((candidate) => candidate._id !== run._id);

    await ctx.db.patch("runs", args.runId, { error: args.code, finishedAt: ctx.now, state: "failed" });
    await giveBack(ctx, run, args.code);
    await ctx.db.patch("sites", run.siteId, { lastRun: { at: run.startedAt, newCount: 0, partial: false, runId: args.runId, state: "failed" } });
    await recordActivity(ctx, {
        action: "run.failed",
        actorId: "system",
        meta: { reason: args.code, runId: String(args.runId) },
        organizationId: args.organizationId,
        subjectId: String(run.siteId),
        subjectType: "site",
    });

    // One notice when a site starts failing, not one for every failed run after it.
    const [site, plan] = await Promise.all([ctx.db.get("sites", run.siteId), planFor(ctx, args.organizationId)]);

    if (site && previous?.state !== "failed" && plan.limits.alerts && (site.recipients.length > 0 || (await hasChannel(ctx, args.organizationId, String(run.siteId))))) {
        await ctx.queues.alertQueue.send({ kind: "failed", organizationId: args.organizationId, runId: String(args.runId), siteId: String(run.siteId) });
    }

    if (site && previous?.state !== "failed" && wantsResultMail(run, site, plan.limits)) {
        await ctx.queues.alertQueue.send({ kind: "result", organizationId: args.organizationId, runId: String(args.runId), siteId: String(run.siteId) });
    }

    return true;
});
