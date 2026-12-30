/**
 * Change alerts (plan 020, step 3): what a check read of each page is compared with what the checks before read of it, and what changed
 * is kept as `page_changes`, shown on the site's "Änderungen" tab and sent with the check's alert.
 *
 * `record` and `recordTexts` are called by the check's action before the run is finished, in batches of pages, on the site's shard. They
 * touch only the pages and texts the check read (a page it did not read keeps its facts and reports nothing), push a state for every fact
 * that was read even when its kind is switched off (so switching it on later cannot fire on stale state), and are idempotent per run: a
 * redelivered batch finds its run's state already there and records nothing twice. The rules of what counts are in `lib/change-watch.ts`.
 *
 * Facts are the public text of a customer's own pages. Rows go with the site and with the organisation.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import type { AlertChange } from "./lib/change-text.js";
import type { ChangeDraft, ChangeKind, ChangeSettings, DiffPart, FactKind } from "./lib/change-watch.js";
import { cleanIgnore, DEFAULT_SETTINGS, diffParts, factChange, MAX_PATTERN_LENGTH, MAX_STATES, pushState, settingsOf, textChange, withoutIgnored } from "./lib/change-watch.js";
import { orgPlan } from "./lib/org-plan.js";
import { pageKey } from "./lib/page-key.js";
import { siteOf } from "./lib/site.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsMutation, rlsQuery } from "./policies/index.js";

const PAGE_BATCH = 100;
/** The most changes the app lists at once, and the most one alert holds. */
export const MAX_LISTED_CHANGES = 100;
const MAX_ALERT_CHANGES = 200;
const MAX_WATCHED = 1000;
/** Lines of unchanged text shown around a changed one in the full diff. */
const CONTEXT = 3;
const MAX_DIFF_OUTPUT = 2000;

const limits = { write: { kind: "token bucket", period: 60_000, rate: 30 } } as const;
const limiter = dbLimiter(limits);

const textModeValidator = v.union(v.literal("additions"), v.literal("any"), v.literal("off"), v.literal("removals"));
const pageValidator = v.object({
    canonical: v.optional(v.string().max(2048)),
    robots: v.optional(v.string().max(200)),
    status: v.number(),
    title: v.optional(v.string().max(300)),
    url: v.string().max(2048),
    vendors: v.optional(v.array(v.string().max(100))),
});
const textValidator = v.object({ kind: v.union(v.literal("imprint"), v.literal("privacy")), lines: v.array(v.string().max(600)), truncated: v.boolean(), url: v.string().max(2048) });

/** What the validator above lets through, written out: a validator's own type is not usable as one. */
interface PageInput {
    canonical?: string | undefined;
    robots?: string | undefined;
    status: number;
    title?: string | undefined;
    url: string;
    vendors?: string[] | undefined;
}

/** The site and its settings when the check may record changes: the plan has alerts, the run is the one being made. */
const readyFor = async (ctx: MutationCtx, args: { organizationId: string; runId: Id<"runs">; siteId: Id<"sites"> }): Promise<{ settings: ChangeSettings } | undefined> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const [site, run, { plan }] = await Promise.all([ctx.db.get("sites", args.siteId), ctx.db.get("runs", args.runId), orgPlan(ctx, args.organizationId)]);

    // Part of the plans that send alerts, like the alerts themselves; a run that is not this site's, or is no longer running, records nothing.
    if (!site || site.organizationId !== args.organizationId || !run || run.siteId !== args.siteId || run.organizationId !== args.organizationId || run.state !== "running" || !plan.limits.alerts) {
        return undefined;
    }

    return { settings: settingsOf(site) };
};

const insertChange = async (ctx: MutationCtx, args: { organizationId: string; runId: Id<"runs">; siteId: Id<"sites"> }, change: ChangeDraft & { fromAt?: number; toAt?: number; url: string }): Promise<void> => {
    await ctx.db.insert("page_changes", { ...change, at: ctx.now, organizationId: args.organizationId, runId: args.runId, siteId: args.siteId });
};

const SETTING_OF: Record<FactKind, keyof ChangeSettings> = { canonical: "canonical", noindex: "noindex", status: "status", title: "title", tracking: "tracking" };

/** The facts of a page as the values its states hold: only what the page's read could judge. */
const valuesOf = (page: PageInput): Partial<Record<"canonical" | "robots" | "status" | "title" | "vendors", string>> => {
    return {
        status: String(page.status),
        ...(page.title === undefined || page.robots === undefined || page.canonical === undefined || page.vendors === undefined
            ? {}
            : { canonical: page.canonical, robots: page.robots, title: page.title, vendors: page.vendors.join("\n") }),
    };
};

const recordPage = async (ctx: MutationCtx, args: { organizationId: string; runId: Id<"runs">; siteId: Id<"sites">; version: number }, settings: ChangeSettings, page: PageInput): Promise<number> => {
    const key = pageKey(page.url);
    const values = valuesOf(page);
    const state = (value: string) => [{ at: ctx.now, runId: args.runId, value }];
    const fresh = {
        canonical: values.canonical === undefined ? [] : state(values.canonical),
        format: args.version,
        lastReadAt: ctx.now,
        robots: values.robots === undefined ? [] : state(values.robots),
        status: state(values.status ?? ""),
        title: values.title === undefined ? [] : state(values.title),
        url: page.url,
        vendors: values.vendors === undefined ? [] : state(values.vendors),
    };
    const row = await ctx.db
        .query("page_facts")
        .withIndex("bySiteKey", (q) => q.eq("siteId", args.siteId).eq("key", key))
        .first();

    if (!row) {
        await ctx.db.insert("page_facts", { ...fresh, firstSeenAt: ctx.now, key, organizationId: args.organizationId, siteId: args.siteId });

        return 0;
    }

    // Facts made another way are a new baseline, never a difference.
    if (row.format !== args.version) {
        await ctx.db.patch("page_facts", row._id, fresh);

        return 0;
    }

    const changes: [FactKind, ChangeDraft | undefined][] = [];
    const patch: Partial<Doc<"page_facts">> = { lastReadAt: ctx.now, url: page.url };
    const read = (name: "canonical" | "robots" | "status" | "title" | "vendors", kind: FactKind): void => {
        const value = values[name];
        const states = row[name];

        // This check's own state is already here: a redelivered batch.
        if (value === undefined || states[0]?.runId === args.runId) {
            return;
        }

        changes.push([kind, factChange(kind, states.map((entry) => entry.value), value)]);
        patch[name] = pushState(states, { at: ctx.now, runId: args.runId, value });
    };

    read("status", "status");
    read("title", "title");
    read("robots", "noindex");
    read("canonical", "canonical");
    read("vendors", "tracking");
    await ctx.db.patch("page_facts", row._id, patch);

    const reported = changes.flatMap(([kind, draft]) => (draft !== undefined && settings[SETTING_OF[kind]] === true ? [draft] : []));

    await Promise.all(reported.map(async (draft) => insertChange(ctx, args, { ...draft, url: page.url })));

    return reported.length;
};

/**
 * Takes in the facts of up to 100 pages a check read. Returns how many changes it recorded. A page seen for the first time records its
 * facts and no change.
 */
export const record = rlsInternalMutation
    .input({ organizationId: v.string(), pages: v.array(pageValidator), runId: v.id("runs"), siteId: v.id("sites"), version: v.number() })
    .mutation(async ({ args, ctx }): Promise<{ changes: number }> => {
        const ready = await readyFor(ctx, args);

        if (ready === undefined || args.pages.length > PAGE_BATCH) {
            return { changes: 0 };
        }

        // One page once: two entries for one address are one read.
        const pages = [...new Map(args.pages.map((page) => [pageKey(page.url), page] as const)).values()];
        const counts = await Promise.all(pages.map(async (page) => recordPage(ctx, args, ready.settings, page)));

        return { changes: counts.reduce((sum, count) => sum + count, 0) };
    });

/** Takes in the privacy policy and the imprint a check read: the new version is kept with the two before it, and a difference is a change. */
export const recordTexts = rlsInternalMutation
    .input({ organizationId: v.string(), runId: v.id("runs"), siteId: v.id("sites"), texts: v.array(textValidator), version: v.number() })
    .mutation(async ({ args, ctx }): Promise<{ changes: number }> => {
        const ready = await readyFor(ctx, args);
        let changes = 0;

        if (ready === undefined) {
            return { changes };
        }

        for (const text of args.texts.slice(0, 2)) {
            // eslint-disable-next-line no-await-in-loop -- two texts, each reads and writes its own versions
            const versions = await ctx.db
                .query("legal_texts")
                .withIndex("bySiteKind", (q) => q.eq("siteId", args.siteId).eq("kind", text.kind))
                .order("desc")
                .take(MAX_STATES);
            const [last] = versions;

            if (last?.runId === args.runId) {
                continue;
            }

            const row = { at: Math.max(ctx.now, (last?.at ?? 0) + 1), format: args.version, kind: text.kind, lines: text.lines.join("\n"), organizationId: args.organizationId, runId: args.runId, siteId: args.siteId, truncated: text.truncated, url: text.url };
            const isComparable = last !== undefined && last.format === args.version;
            const draft = isComparable ? textChange(text.kind, versions.map((version) => version.lines.split("\n")), text.lines, ready.settings) : undefined;

            // eslint-disable-next-line no-await-in-loop -- see above
            await Promise.all([
                ctx.db.insert("legal_texts", row),
                // The new version and the two before it are kept; facts made another way are not comparable and go.
                ...versions.filter((version, index) => !isComparable || index >= MAX_STATES - 1).map(async (version) => ctx.db.delete("legal_texts", version._id)),
                ...(draft === undefined || last === undefined ? [] : [insertChange(ctx, args, { ...draft, fromAt: last.at, toAt: row.at, url: text.url })]),
            ]);
            changes += draft === undefined ? 0 : 1;
        }

        return { changes };
    });

/** What one change looks like on the screen and in an alert. */
export interface ChangeRow {
    added: string[];
    addedCount: number;
    after: string;
    at: number;
    before: string;
    id: string;
    kind: ChangeKind;
    removed: string[];
    removedCount: number;
    runId: string;
    url: string;
}

const toRow = (row: Doc<"page_changes">): ChangeRow => {
    return {
        added: row.added,
        addedCount: row.addedCount,
        after: row.after,
        at: row.at,
        before: row.before,
        id: String(row._id),
        kind: row.kind,
        removed: row.removed,
        removedCount: row.removedCount,
        runId: String(row.runId),
        url: row.url,
    };
};

/** The changes a run found, for its alert: at most `MAX_ALERT_CHANGES`, in the order they were found. */
export const changesOfRun = async (ctx: QueryCtx, runId: Id<"runs">): Promise<AlertChange[]> => {
    const rows = await ctx.db
        .query("page_changes")
        .withIndex("byRun", (q) => q.eq("runId", runId))
        .take(MAX_ALERT_CHANGES);

    return rows.map((row) => {
        return { added: row.added, addedCount: row.addedCount, after: row.after, before: row.before, kind: row.kind, removed: row.removed, removedCount: row.removedCount, url: row.url };
    });
};

/** What the site's checks compare: the pages whose facts are kept (at most 1,000 counted) and which of the two texts. */
export interface Watched {
    pages: number;
    texts: number;
}

/** The changes of a site, newest first; only those of one run when `runId` is given. */
export const list = rlsQuery
    .input({ runId: v.optional(v.id("runs")), siteId: v.id("sites") })
    .query(async ({ args: { runId, siteId }, ctx }): Promise<{ allowed: boolean; changes: ChangeRow[]; watched: Watched }> => {
    const { organizationId } = await requireAction(ctx, "sites.read");

    await siteOf(ctx, siteId, organizationId);

    const [{ plan }, rows, facts, texts] = await Promise.all([
        orgPlan(ctx, organizationId),
        runId === undefined
            ? ctx.db
                  .query("page_changes")
                  .withIndex("bySite", (q) => q.eq("siteId", siteId))
                  .order("desc")
                  .take(MAX_LISTED_CHANGES)
            : ctx.db
                  .query("page_changes")
                  .withIndex("byRun", (q) => q.eq("runId", runId))
                  .take(MAX_LISTED_CHANGES),
        // What the tab says is compared; the list of one run does not show it.
        runId === undefined
            ? ctx.db
                  .query("page_facts")
                  .withIndex("bySiteRead", (q) => q.eq("siteId", siteId))
                  .take(MAX_WATCHED + 1)
            : [],
        runId === undefined
            ? ctx.db
                  .query("legal_texts")
                  .withIndex("bySiteKind", (q) => q.eq("siteId", siteId))
                  .take(MAX_STATES * 2)
            : [],
    ]);

    return {
        allowed: plan.limits.alerts,
        changes: rows.filter((row) => row.siteId === siteId && row.organizationId === organizationId).map((row) => toRow(row)),
        watched: { pages: Math.min(facts.length, MAX_WATCHED), texts: new Set(texts.map((row) => row.kind)).size },
    };
});

export interface WatchSettings extends ChangeSettings {
    /** The plan includes alerts, which the change alerts are part of. */
    allowed: boolean;
}

/** The site's change settings, defaults filled in. */
export const settings = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<WatchSettings> => {
    const { organizationId } = await requireAction(ctx, "sites.read");
    const [site, { plan }] = await Promise.all([siteOf(ctx, siteId, organizationId), orgPlan(ctx, organizationId)]);

    return { ...settingsOf(site), allowed: plan.limits.alerts };
});

/** Saves what the site is told: each kind on or off, the two texts, and the ignore patterns (owners and admins). */
export const setSettings = rlsMutation
    .input({
        canonical: v.boolean(),
        ignore: v.array(v.string().max(MAX_PATTERN_LENGTH * 2)),
        imprint: textModeValidator,
        noindex: v.boolean(),
        privacy: textModeValidator,
        siteId: v.id("sites"),
        status: v.boolean(),
        title: v.boolean(),
        tracking: v.boolean(),
    })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args: { siteId, ...next }, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "sites.update");
        const [site, { plan }] = await Promise.all([siteOf(ctx, siteId, organizationId), orgPlan(ctx, organizationId)]);

        if (!plan.limits.alerts) {
            throw planLimitError("change alerts are part of the Pro and Agency plans");
        }

        const changeWatch = { ...DEFAULT_SETTINGS, ...next, ignore: cleanIgnore(next.ignore) };

        await ctx.db.patch("sites", siteId, { changeWatch });
        await recordActivity(ctx, { action: "site.updated", actorId: userId, meta: { fields: ["changeWatch"] }, organizationId, subjectId: String(site._id), subjectType: "site" });
        ctx.log.info("changes.settings_saved", { ignorePatterns: changeWatch.ignore.length, organizationId, siteId: String(siteId) });

        return null;
    });

/** A line of the full diff: a changed line, or a run of unchanged ones cut to its edges. */
export interface DiffView {
    parts: (DiffPart | { skipped: number })[];
    /** The two stored versions were both still there; false when the diff is the excerpt the change kept. */
    isComplete: boolean;
}

/** Unchanged runs longer than twice the context become their edges and a count. */
const withContext = (parts: readonly DiffPart[]): DiffView["parts"] => {
    let budget = MAX_DIFF_OUTPUT;

    return parts.flatMap((part, index): DiffView["parts"] => {
        if (part.state !== "same") {
            budget -= part.lines.length;

            return budget < 0 ? [] : [part];
        }

        const head = index === 0 ? 0 : CONTEXT;
        const tail = index === parts.length - 1 ? 0 : CONTEXT;

        if (part.lines.length <= head + tail + 1) {
            return [part];
        }

        return [
            ...(head === 0 ? [] : [{ lines: part.lines.slice(0, head), state: "same" as const }]),
            { skipped: part.lines.length - head - tail },
            ...(tail === 0 ? [] : [{ lines: part.lines.slice(-tail), state: "same" as const }]),
        ];
    });
};

/**
 * The whole diff of a text change, made from the two stored versions while both are kept (the last three of each text), with the site's
 * ignore lines applied as when the change was found. Else the excerpt the change kept: its added and removed lines, at most 50 each.
 */
export const textDiff = rlsQuery.input({ changeId: v.id("page_changes") }).query(async ({ args: { changeId }, ctx }): Promise<DiffView> => {
    const { organizationId } = await requireAction(ctx, "sites.read");
    const change = await ctx.db.get("page_changes", changeId);

    if (!change || change.organizationId !== organizationId || (change.kind !== "privacy" && change.kind !== "imprint")) {
        throw new LunoraError("NOT_FOUND", "change not found");
    }

    const site = await ctx.db.get("sites", change.siteId);
    const kind = change.kind;
    const versions = await ctx.db
        .query("legal_texts")
        .withIndex("bySiteKind", (q) => q.eq("siteId", change.siteId).eq("kind", kind))
        .order("desc")
        .take(MAX_STATES);
    const from = versions.find((version) => version.at === change.fromAt);
    const to = versions.find((version) => version.at === change.toAt);

    if (!from || !to) {
        return {
            isComplete: false,
            parts: [...(change.removed.length === 0 ? [] : [{ lines: change.removed, state: "removed" as const }]), ...(change.added.length === 0 ? [] : [{ lines: change.added, state: "added" as const }])],
        };
    }

    const ignore = site === null ? [] : settingsOf(site).ignore;

    return { isComplete: true, parts: withContext(diffParts(withoutIgnored(from.lines.split("\n"), ignore), withoutIgnored(to.lines.split("\n"), ignore))) };
});
