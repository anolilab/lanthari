/**
 * Triage of a site's findings: open, fixed, ignored or a false positive, per finding anchor (the engine's stable name).
 *
 * - `list` reads the states of a site; no row means open.
 * - `setStatus` is a person's (or, later, an agent's) decision, recorded in the activity feed.
 * - `reconcileFindings` runs inside `runs.finish`: a later run proves a fix, or reopens a fix that did not hold. A partial
 *   run or a rules change proves nothing, so it changes no state.
 * - `ignoredAnchors` lets alerts leave out what the customer chose to ignore.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction, viaOf } from "./authz.js";
import { clientNameOf, clientNames } from "./client-records.js";
import { applyAcross } from "./lib/across.js";
import { findingDetails, reportWithCarried } from "./lib/carried.js";
import { csvFilename, findingsCsv } from "./lib/csv-findings.js";
import { appBaseUrl } from "./lib/env.js";
import { AGENT_LIMITS } from "./lib/agent-limits.js";
import type { FindingStatus } from "./lib/finding-status.js";
import { MAX_STATUS_BATCH } from "./lib/finding-status.js";
import type { Settled, UntestedProbe } from "./lib/findings.js";
import { anchorOf, isUnreadProbeState } from "./lib/findings.js";
import { orgPlan } from "./lib/org-plan.js";
import type { ReportFinding } from "./lib/report.js";
import { readReport } from "./lib/report.js";
import { siteOf } from "./lib/site.js";
import { internal } from "#lunora/_generated/internal.js";
import { MAX_SITES } from "./plans.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsMutation, rlsQuery } from "./policies/index.js";

const statusValidator = v.union(v.literal("open"), v.literal("fixed"), v.literal("ignored"), v.literal("false-positive"));

const limits = { write: { kind: "token bucket", period: 60_000, rate: 60 } } as const;

const limiter = dbLimiter(limits);

export const MAX_STATES = 500;

/** The feed action for a person's decision. */
const ACTION: Record<FindingStatus, "finding.false-positive" | "finding.fixed" | "finding.ignored" | "finding.reopened"> = {
    "false-positive": "finding.false-positive",
    fixed: "finding.fixed",
    ignored: "finding.ignored",
    open: "finding.reopened",
};

/** The triage states of a site, optionally of one status. Bounded: a site has at most a few hundred findings. */
export const list = rlsQuery
    .input({ siteId: v.id("sites"), status: v.optional(statusValidator) })
    .query(async ({ args: { siteId, status }, ctx }): Promise<Doc<"finding_states">[]> => {
        const { organizationId } = await requireAction(ctx, "findings.read");

        await siteOf(ctx, siteId, organizationId);

        const rows =
            status === undefined
                ? await ctx.db
                      .query("finding_states")
                      .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId))
                      .take(MAX_STATES)
                : await ctx.db
                      .query("finding_states")
                      .withIndex("bySiteStatus", (q) => q.eq("siteId", siteId).eq("status", status))
                      .take(MAX_STATES);

        return rows.filter((row) => row.organizationId === organizationId);
    });

/** Reads shared across one triage call: its sites, their latest finished runs and the keys of those runs. */
interface TriageReads {
    latestKeys: Map<Id<"sites">, Map<string, string>>;
    latestRuns: Map<Id<"sites">, Doc<"runs"> | undefined>;
    sites: Map<Id<"sites">, Doc<"sites">>;
}

const readsOf = (): TriageReads => ({ latestKeys: new Map(), latestRuns: new Map(), sites: new Map() });

/** The site, cached per call; `siteOf` still refuses a site of another organisation. */
const siteIn = async (ctx: QueryCtx, siteId: Id<"sites">, organizationId: string, reads: TriageReads): Promise<Doc<"sites">> => {
    const cached = reads.sites.get(siteId);

    if (cached !== undefined) {
        return cached;
    }

    const site = await siteOf(ctx, siteId, organizationId);

    reads.sites.set(siteId, site);

    return site;
};

/** The site's latest finished run, cached per call. */
const latestRunIn = async (ctx: QueryCtx, siteId: Id<"sites">, reads?: TriageReads): Promise<Doc<"runs"> | undefined> => {
    if (reads?.latestRuns.has(siteId)) {
        return reads.latestRuns.get(siteId);
    }

    const runs = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .order("desc")
        .take(10);
    const latest = runs.find((run) => run.state === "complete" || run.state === "partial");

    reads?.latestRuns.set(siteId, latest);

    return latest;
};

/** The keys of the findings in the site's latest finished run: what a status may be set on without an existing row. */
const latestKeys = async (ctx: QueryCtx, siteId: Id<"sites">, reads?: TriageReads): Promise<Map<string, string>> => {
    const cached = reads?.latestKeys.get(siteId);

    if (cached !== undefined) {
        return cached;
    }

    const latest = await latestRunIn(ctx, siteId, reads);
    const keys = new Map((latest?.findings ?? []).map((finding) => [finding.key, finding.ruleId]));

    reads?.latestKeys.set(siteId, keys);

    return keys;
};

/**
 * Whether the finding behind `anchor` in the site's latest run needs legal review (read from the stored report, or the one of the
 * check that last saw it when it is carried over: `findingDetails`).
 */
const needsLegalReview = async (ctx: QueryCtx, latest: Doc<"runs"> | undefined, anchor: string): Promise<boolean> => {
    const finding = latest === undefined ? undefined : await findingDetails(ctx, latest, anchor);

    // Unknown is treated as "needs review": refusing a status is safer than letting an agent decide a legal question.
    return finding === undefined || finding["needsLegalReview"] !== false;
};

/**
 * Keeps a site under `MAX_STATES` rows, so every read of its states (`take(MAX_STATES)`) sees all of them. This insert is
 * the only one, so the bound holds by construction. At the bound, the oldest rows of findings that a run proved fixed and
 * that are gone make room; they are history. A site whose rows are all still in use refuses the new one.
 */
const makeRoom = async (ctx: MutationCtx, siteId: Id<"sites">, reads?: TriageReads): Promise<void> => {
    const rows = await ctx.db
        .query("finding_states")
        .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId))
        .take(MAX_STATES);

    if (rows.length < MAX_STATES) {
        return;
    }

    const current = await latestKeys(ctx, siteId, reads);
    const history = rows
        .filter((row) => row.status === "fixed" && typeof row.verifiedAt === "number" && !current.has(row.anchor))
        .sort((a, b) => a.updatedAt - b.updatedAt)
        .slice(0, rows.length - MAX_STATES + 1);

    if (history.length === 0) {
        throw new LunoraError("UNPROCESSABLE", "this site has too many triaged findings; reopen or clear some first");
    }

    await Promise.all(history.map(async (row) => ctx.db.delete("finding_states", row._id)));
};

interface StatusChange {
    anchor: string;
    note?: string | undefined;
    siteId: Id<"sites">;
    status: FindingStatus;
}

/** One person's decision on one finding: the state, and the feed row. The anchor must name a finding of the site's latest run, or one that already has a state. */
const applyStatus = async (ctx: MutationCtx, caller: { organizationId: string; userId: string }, via: Awaited<ReturnType<typeof viaOf>>, { anchor, note, siteId, status }: StatusChange, reads: TriageReads): Promise<void> => {
    const { organizationId, userId } = caller;

    await siteIn(ctx, siteId, organizationId, reads);

    const existing = await ctx.db
        .query("finding_states")
        .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId).eq("anchor", anchor))
        .first();
    const ruleId = existing?.ruleId ?? (await latestKeys(ctx, siteId, reads)).get(anchor);

    if (ruleId === undefined) {
        throw new LunoraError("NOT_FOUND", "no such finding on the site's latest run");
    }

    // An agent proposes, a person decides: through MCP no finding is silenced, and a finding that needs legal review
    // keeps its status for a person to set.
    if (via.via === "mcp") {
        if (status === "ignored" || status === "false-positive") {
            throw new LunoraError("FORBIDDEN", "only a person may ignore a finding or mark it a false positive");
        }

        if (await needsLegalReview(ctx, await latestRunIn(ctx, siteId, reads), anchor)) {
            throw new LunoraError("FORBIDDEN", "this finding needs legal review: a person decides its status");
        }
    }

    if (existing) {
        await ctx.db.patch("finding_states", existing._id, {
            actorId: userId,
            // A patch cannot set a field to `undefined`: no note given leaves the stored one as it is.
            ...(note === undefined ? {} : { note }),
            status,
            updatedAt: ctx.now,
            ...(status === "fixed" ? {} : { verifiedAt: null }),
            ...(status === "open" && existing.status !== "open" ? { reopenedAt: ctx.now } : {}),
        });
    } else {
        await makeRoom(ctx, siteId, reads);
        await ctx.db.insert("finding_states", { actorId: userId, anchor, createdAt: ctx.now, note, organizationId, ruleId, siteId, status, updatedAt: ctx.now });
    }

    const action = ACTION[status];

    await recordActivity(ctx, { action, actorId: userId, meta: { anchor, ...via }, organizationId, subjectId: String(siteId), subjectType: "site" });
    ctx.log.info(action, { organizationId, subjectId: String(siteId) });
};

/**
 * Sets a finding's status. The anchor must name a finding of the site's latest run, or one that already has a state, so a
 * typo cannot create a status. A person may mark a finding fixed; only a later run sets `verifiedAt`.
 */
export const setStatus = rlsMutation
    .input({ anchor: v.string().max(2048), note: v.optional(v.string().max(AGENT_LIMITS.noteLength)), siteId: v.id("sites"), status: statusValidator })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ status: FindingStatus }> => {
        const caller = await requireAction(ctx, "findings.triage");

        await applyStatus(ctx, caller, await viaOf(ctx), args, readsOf());

        return { status: args.status };
    });

/**
 * The same status for several findings (the one finding of a group on its websites), as `setStatus` sets it for each, in one call and so
 * as one unit of the caller's write limit. All or none: one finding that cannot be set refuses the call and changes nothing.
 */
export const setStatusMany = rlsMutation
    .input({ items: v.array(v.object({ anchor: v.string().max(2048), siteId: v.id("sites") })).max(MAX_STATUS_BATCH), status: statusValidator })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ changed: number }> => {
        const caller = await requireAction(ctx, "findings.triage");
        const via = await viaOf(ctx);
        const reads = readsOf();

        for (const item of args.items) {
            // One after the other: each may need room in its site's states, and the feed keeps the order.
            // eslint-disable-next-line no-await-in-loop -- see above
            await applyStatus(ctx, caller, via, { ...item, status: args.status }, reads);
        }

        return { changed: args.items.length };
    });

export interface ReconcileInput {
    finishedAt: number;
    /** The rule of each of the new run's findings, by anchor. */
    ruleOf: ReadonlyMap<string, string>;
    /** Rules the new run could not test: a finding of theirs that is missing proves nothing. */
    notTestedRuleIds: ReadonlySet<string>;
    /** What the exposed-files probe did not test in the new run (`untestedProbe`): a state about such a rule or address proves nothing either. */
    untestedProbe?: UntestedProbe | undefined;
    organizationId: string;
    runId: Id<"runs">;
    /** What the check made of the site's findings (`settleSite`): which are carried over, which were about one page, which prove nothing. */
    settlement: Pick<Settled, "carriedKeys" | "diff" | "pagedAnchors" | "unprovenKeys">;
    siteId: Id<"sites">;
}

/**
 * Moves the site's triage states after a run, inside `runs.finish`'s transaction:
 *
 * - gone, open, its rule ran and the rules did not change → fixed and verified;
 * - gone, fixed by a person and not yet verified, same conditions → verified;
 * - closed because its rule no longer applies to the site (`diff.noLongerApplies`) → unchanged: it is not fixed;
 * - carried over because its page was not read again → unchanged, not even `lastSeenRunId` moves, whatever the rules did;
 * - gone, but its rule was not tested, the rules changed, it was seen under older rules (its page was read again, but the rule
 *   may be what changed), or its rule still reports a finding nobody has triaged (the same finding may only have changed its anchor,
 *   because the items it lists changed) → unchanged. A finding about one page has its page in its anchor, so another page's finding
 *   of the same rule says nothing about it;
 * - present and fixed → open again (the fix did not hold);
 * - present otherwise → only `lastSeenRunId`.
 *
 * Writes no activity rows: no person acted, and the run's diff already shows the change.
 */
export const reconcileFindings = async (ctx: MutationCtx, input: ReconcileInput): Promise<void> => {
    const { carriedKeys, diff, pagedAnchors, unprovenKeys } = input.settlement;
    // Closed because the rule no longer applies: the finding did not go away, so it is not fixed and not verified, and a person's status stays as it was.
    const noLongerApplies = new Set(diff.noLongerApplies ?? []);
    const rows = await ctx.db
        .query("finding_states")
        .withIndex("bySiteAnchor", (q) => q.eq("siteId", input.siteId))
        .take(MAX_STATES);

    const triaged = new Set(rows.map((row) => row.anchor));
    // Rules with a finding in this run that has no state: a gone state of theirs may be that finding under a new anchor.
    const untriagedRuleIds = new Set([...input.ruleOf].filter(([anchor]) => !triaged.has(anchor)).map(([, ruleId]) => ruleId));

    await Promise.all(
        rows
            .filter((row) => row.organizationId === input.organizationId)
            .map(async (row) => {
                if (carriedKeys.has(row.anchor) || noLongerApplies.has(row.anchor)) {
                    return;
                }

                if (input.ruleOf.has(row.anchor)) {
                    const reopened = row.status === "fixed" ? { reopenedAt: input.finishedAt, status: "open" as const, verifiedAt: null } : {};

                    await ctx.db.patch("finding_states", row._id, { lastSeenRunId: input.runId, ...reopened, updatedAt: input.finishedAt });

                    return;
                }

                const proven = !diff.rulesChanged && (input.untestedProbe === undefined || !isUnreadProbeState(row, input.untestedProbe)) && !unprovenKeys.has(row.anchor) && !input.notTestedRuleIds.has(row.ruleId) && (pagedAnchors.has(row.anchor) || !untriagedRuleIds.has(row.ruleId));

                if (proven && (row.status === "open" || (row.status === "fixed" && (row.verifiedAt ?? undefined) === undefined))) {
                    await ctx.db.patch("finding_states", row._id, { status: "fixed", updatedAt: input.finishedAt, verifiedAt: input.finishedAt });
                }
            }),
    );
};

/** The anchors the customer chose to leave alone on a site: ignored or a false positive. */
export const ignoredAnchors = async (ctx: QueryCtx, organizationId: string, siteId: Id<"sites">): Promise<Set<string>> => {
    const rows = await Promise.all(
        (["ignored", "false-positive"] as const).map(async (status) =>
            ctx.db
                .query("finding_states")
                .withIndex("bySiteStatus", (q) => q.eq("siteId", siteId).eq("status", status))
                .take(MAX_STATES),
        ),
    );

    return new Set(
        rows
            .flat()
            .filter((row) => row.organizationId === organizationId)
            .map((row) => row.anchor),
    );
};

/** One observation of the latest finished check of a website, for the list across websites. */
export interface AcrossRow {
    anchor: string;
    /** The member working on it, if any. */
    assigneeId: string | null;
    /** The website's client (`clients`), or none. */
    clientId: string | null;
    /** The client's name, for the list and the CSV. */
    clientName: string | null;
    /** New in that check, against the one before. */
    fresh: boolean;
    /** When a check last saw the finding, if it was carried over from an earlier check because its page was not read since. */
    lastSeenAt: number | null;
    /** The page it is about; none for a finding about the website as a whole. */
    page: string | null;
    /** The rule that found it: the same rule on several websites is one finding to the person reading the list. */
    ruleId: string;
    runId: string;
    severity: "high" | "low" | "medium";
    siteId: string;
    siteName: string;
    status: FindingStatus;
    title: string;
}

/**
 * Every website's latest finished check, its observations and their status: the list an agency works through, across
 * websites. Bounded by the plan's website limit and each check's stored list; the client filters.
 */
export const across = rlsQuery.query(async ({ ctx }): Promise<AcrossRow[]> => {
    const { organizationId } = await requireAction(ctx, "findings.read");

    return acrossRows(ctx, organizationId);
});

const acrossRows = async (ctx: QueryCtx, organizationId: string): Promise<AcrossRow[]> => {
    const [sites, names] = await Promise.all([
        ctx.db
            .query("sites")
            .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
            .take(MAX_SITES),
        clientNames(ctx, organizationId),
    ]);
    const isFinished = (run: Doc<"runs"> | undefined): run is Doc<"runs"> => run !== undefined && (run.state === "complete" || run.state === "partial");
    const latestRunIds = [...new Set(sites.flatMap((site) => (site.lastRun !== undefined && (site.lastRun.state === "complete" || site.lastRun.state === "partial") ? [site.lastRun.runId] : [])))];
    const runById = new Map<Id<"runs">, Doc<"runs">>();

    if (latestRunIds.length > 0) {
        const { page } = await ctx.db.runs.findMany({ limit: latestRunIds.length, where: { _id: { in: latestRunIds } } });

        for (const run of page) {
            runById.set(run._id, run);
        }
    }

    const latestRuns = await Promise.all(
        sites.map(async (site): Promise<{ latest: Doc<"runs"> | undefined; site: Doc<"sites"> }> => {
            const fromSummary = site.lastRun === undefined ? undefined : runById.get(site.lastRun.runId);

            if (isFinished(fromSummary)) {
                return { latest: fromSummary, site };
            }

            const runs = await ctx.db
                .query("runs")
                .withIndex("bySite", (q) => q.eq("siteId", site._id))
                .order("desc")
                .take(10);

            return { latest: runs.find((run) => run.state === "complete" || run.state === "partial"), site };
        }),
    );
    const withFinished = latestRuns.filter((entry): entry is { latest: Doc<"runs">; site: Doc<"sites"> } => entry.latest !== undefined);
    const statesBySite = new Map<Id<"sites">, Doc<"finding_states">[]>();

    if (withFinished.length > 0) {
        const siteIds = withFinished.map(({ site }) => site._id);
        const { page } = await ctx.db.finding_states.findMany({ limit: siteIds.length * MAX_STATES, where: { organizationId, siteId: { in: siteIds } } });

        for (const row of page) {
            const rows = statesBySite.get(row.siteId);

            if (rows === undefined) {
                statesBySite.set(row.siteId, [row]);
            } else {
                rows.push(row);
            }
        }
    }

    return withFinished.flatMap(({ latest, site }): AcrossRow[] => {
        const own = (statesBySite.get(site._id) ?? []).filter((row) => row.organizationId === organizationId);
        const statusOf = new Map(own.map((row) => [row.anchor, row.status]));
        const assigneeOf = new Map(own.map((row) => [row.anchor, row.assigneeId ?? null]));
        const fresh = new Set(latest.diff?.new ?? []);
        const clientName = clientNameOf(site, names);

        return latest.findings.map((finding) => ({
            anchor: finding.key,
            assigneeId: assigneeOf.get(finding.key) ?? null,
            clientId: site.clientId ?? null,
            clientName,
            fresh: fresh.has(finding.key),
            lastSeenAt: finding.lastSeenAt ?? null,
            page: finding.page ?? null,
            ruleId: finding.ruleId,
            runId: String(latest._id),
            severity: finding.severity,
            siteId: String(site._id),
            siteName: site.name,
            status: statusOf.get(finding.key) ?? "open",
            title: finding.title,
        }));
    });
};

/**
 * The list across websites as a CSV file, with the filters the screen has at that moment (applied by the same function the
 * screen uses). The words follow `locale`; the plan gate is the one of the run export.
 */
export const exportAcross = rlsQuery
    .input({
        assignee: v.optional(v.string().max(200)),
        client: v.optional(v.string().max(200)),
        locale: v.union(v.literal("de"), v.literal("en")),
        severity: v.optional(v.union(v.literal("high"), v.literal("medium"), v.literal("low"))),
        status: v.optional(v.union(statusValidator, v.literal("alle"))),
    })
    .query(async ({ args, ctx }): Promise<{ csv: string; filename: string }> => {
        const { organizationId } = await requireAction(ctx, "runs.export");

        if (!(await orgPlan(ctx, organizationId)).plan.limits.reportExport) {
            throw planLimitError("report export is part of the Pro and Agency plans");
        }

        const shown = applyAcross(await acrossRows(ctx, organizationId), { assignee: args.assignee, client: args.client, severity: args.severity, status: args.status });
        const findingsOf = new Map<string, Map<string, ReportFinding>>();

        await Promise.all(
            [...new Set(shown.map((row) => row.runId))].map(async (runId) => {
                const [run, stored] = await Promise.all([
                    ctx.db.get("runs", runId as Id<"runs">),
                    ctx.db
                        .query("run_reports")
                        .withIndex("byRun", (q) => q.eq("runId", runId as Id<"runs">))
                        .first(),
                ]);
                // The list holds the findings carried over from earlier checks too: their text is added from the checks that last saw them.
                const report = run && stored && stored.organizationId === organizationId ? readReport(await reportWithCarried(ctx, run, stored.json)) : undefined;

                findingsOf.set(runId, new Map((report?.findings ?? []).map((finding) => [anchorOf(finding), finding])));
            }),
        );

        const baseUrl = await appBaseUrl(ctx);
        const rows = shown.flatMap((row) => {
            const finding = findingsOf.get(row.runId)?.get(row.anchor);

            return finding ? [{ clientName: row.clientName, finding, runId: row.runId, siteId: row.siteId, siteName: row.siteName, status: row.status }] : [];
        });

        // lunora-advisor-exempt nondeterministic_query_mutation -- the name carries the day the list was taken
        return { csv: findingsCsv(args.locale, baseUrl, rows), filename: csvFilename("observations", new Date().toISOString().slice(0, 10)) };
    });

/**
 * Sets or clears who works on a finding. Assigning leaves the status alone; a finding with no state row gets one, open, with
 * the assignee, under the same rules as `setStatus` (the anchor must name a finding of the latest run). Internal: the action
 * `assignees.assign` checks the role and that the assignee is a member of the organisation.
 */
export const applyAssignee = rlsInternalMutation
    .input({ anchor: v.string().max(2048), assigneeId: v.union(v.string().max(200), v.null()), organizationId: v.string(), siteId: v.id("sites"), userId: v.string(), via: v.union(v.literal("mcp"), v.literal("web")) })
    .mutation(async ({ args, ctx }): Promise<{ assigneeId: string | null }> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        await siteOf(ctx, args.siteId, args.organizationId);

        const existing = await ctx.db
            .query("finding_states")
            .withIndex("bySiteAnchor", (q) => q.eq("siteId", args.siteId).eq("anchor", args.anchor))
            .first();
        const ruleId = existing?.ruleId ?? (await latestKeys(ctx, args.siteId)).get(args.anchor);

        if (ruleId === undefined) {
            throw new LunoraError("NOT_FOUND", "no such finding on the site's latest run");
        }

        if (existing) {
            if ((existing.assigneeId ?? null) === args.assigneeId) {
                return { assigneeId: args.assigneeId };
            }

            await ctx.db.patch("finding_states", existing._id, { assigneeId: args.assigneeId, updatedAt: ctx.now });
        } else if (args.assigneeId !== null) {
            await makeRoom(ctx, args.siteId);
            await ctx.db.insert("finding_states", {
                actorId: args.userId,
                anchor: args.anchor,
                assigneeId: args.assigneeId,
                createdAt: ctx.now,
                organizationId: args.organizationId,
                ruleId,
                siteId: args.siteId,
                status: "open",
                updatedAt: ctx.now,
            });
        } else {
            return { assigneeId: null };
        }

        const action = args.assigneeId === null ? "finding.unassigned" : "finding.assigned";

        await recordActivity(ctx, {
            action,
            actorId: args.userId,
            meta: { anchor: args.anchor, ...(args.assigneeId === null ? {} : { assigneeId: args.assigneeId }), via: args.via },
            organizationId: args.organizationId,
            subjectId: String(args.siteId),
            subjectType: "site",
        });
        ctx.log.info(action, { organizationId: args.organizationId, subjectId: String(args.siteId) });

        return { assigneeId: args.assigneeId };
    });

const CLEAR_BATCH = 100;

/**
 * Removes a person from every finding of the organisation they were assigned to, when they leave or are removed. A batch at a
 * time, scheduling itself again while there are more. The findings keep their status.
 */
export const clearAssignee = rlsInternalMutation.input({ organizationId: v.string(), userId: v.string() }).mutation(async ({ args, ctx }): Promise<{ cleared: number }> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const rows = await ctx.db
        .query("finding_states")
        .withIndex("byOrgAssignee", (q) => q.eq("organizationId", args.organizationId).eq("assigneeId", args.userId))
        .take(CLEAR_BATCH);

    await Promise.all(rows.map((row) => ctx.db.patch("finding_states", row._id, { assigneeId: null })));

    if (rows.length === CLEAR_BATCH) {
        await ctx.scheduler.runAfter(0, internal.findings.clearAssignee, args, { shardKey: args.organizationId });
    }

    return { cleared: rows.length };
});
