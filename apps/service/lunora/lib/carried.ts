/**
 * Findings carried over from earlier checks (the ones about pages the latest check did not read). A carried finding's details (its
 * observation, recommendation, fix, whether it needs legal review) live in the stored report of the check that last saw it, not in
 * the latest one: `findingDetails` is the one place that says so.
 *
 * `reportWithCarried` adds them to a run's report for what leaves the app: the stored report holds only what the check read, the
 * export, the share link and the MCP work order show the whole state of the site, as the observations do.
 */
import type { Doc, Id, QueryCtx } from "#lunora/_generated/server.js";

import type { BfsgScope } from "./bfsg-scope.js";
import { scopeOfReport, withoutScopeNote } from "./bfsg-scope.js";
import { anchorOf, parseEngineReport } from "./findings.js";
import type { EngineFinding } from "./findings.js";
import { pageKey } from "./page-key.js";
import { isRecord, withoutImages } from "./shot-image.js";

/** The mark a carried finding gets in the report JSON. */
export interface CarriedMark {
    /** When the check that last saw the finding ran. */
    lastSeenAt: number;
    /** The check that last saw the finding. */
    lastSeenRunId: string;
}

/** A stored report's findings by anchor, and the BFSG answer it was made under. */
interface StoredFindings {
    findings: Map<string, EngineFinding>;
    scope: BfsgScope;
}

/** The findings of stored reports by anchor, each report read and parsed once however many findings ask for it. */
export type DetailsCache = Map<string, Promise<StoredFindings | undefined>>;

const findingsOfReport = async (ctx: QueryCtx, runId: Id<"runs">, cache: DetailsCache): Promise<StoredFindings | undefined> => {
    const cached = cache.get(String(runId));

    if (cached !== undefined) {
        return cached;
    }

    const loaded = (async (): Promise<StoredFindings | undefined> => {
        const stored = await ctx.db.query("run_reports").withIndex("byRun", (q) => q.eq("runId", runId)).first();
        let source: unknown;

        try {
            source = stored === null ? undefined : JSON.parse(stored.json);
        } catch {
            source = undefined;
        }

        const report = parseEngineReport(source);

        return report === undefined ? undefined : { findings: new Map(report.findings.map((entry) => [anchorOf(entry), entry])), scope: scopeOfReport(report) };
    })();

    cache.set(String(runId), loaded);

    return loaded;
};

/**
 * The engine's finding for `anchor` as `run` shows it: from the report of the check that last saw it when `run` carries it over,
 * else from `run`'s own report. Undefined when that report is gone (its check was pruned) or does not hold the finding.
 *
 * A carried finding keeps its severity (its key and the counts stand on it), but not the note a BFSG answer added to its wording when
 * `run`'s own report was made under another answer: that note would state what the operator no longer says.
 */
export const findingDetails = async (ctx: QueryCtx, run: Doc<"runs">, anchor: string, cache: DetailsCache = new Map()): Promise<EngineFinding | undefined> => {
    const source = run.findings.find((entry) => entry.key === anchor)?.lastSeenRunId ?? run._id;
    const seen = await findingsOfReport(ctx, source, cache);
    const finding = seen?.findings.get(anchor);

    if (finding === undefined || source === run._id) {
        return finding;
    }

    return (await findingsOfReport(ctx, run._id, cache))?.scope === seen?.scope ? finding : withoutScopeNote(finding);
};

/** A carried finding as the report would show it when the report that saw it is gone (its check was pruned): what the run kept of it. */
const keptFinding = (finding: Doc<"runs">["findings"][number]): EngineFinding => {
    return {
        anchor: finding.key,
        group: finding.group,
        id: finding.ruleId,
        // Unknown details are treated as needing a person: nothing here may be settled without one.
        needsLegalReview: true,
        observation: "",
        ...(finding.page === undefined ? {} : { page: finding.page }),
        ruleId: finding.ruleId,
        severity: finding.severity,
        state: "found",
        title: finding.title,
    };
};

/**
 * A carried finding that names its places only (an accessibility rule over several pages) as the check that last saw it listed them, cut to the
 * places that remain (`finding.places`, which the settling already thinned): the elements of a page a later check scanned and found clean are stale.
 * `locationsTotal` drops by the elements removed (elements the engine never listed are not proven clean). A finding with nothing left to show keeps
 * neither field; one with a page of its own, or stored without places, is left as it is.
 */
const withRemainingPlaces = (original: EngineFinding, finding: Doc<"runs">["findings"][number]): EngineFinding => {
    const { locations, locationsTotal, ...rest } = original;

    if (finding.page !== undefined || finding.places === undefined || !Array.isArray(locations)) {
        return original;
    }

    const remaining = new Set(finding.places.map((place) => pageKey(place)));
    const kept = locations.filter((location: unknown) => !isRecord(location) || typeof location["page"] !== "string" || remaining.has(pageKey(location["page"])));

    if (kept.length === 0) {
        return rest as EngineFinding;
    }

    const total = typeof locationsTotal === "number" ? Math.max(locationsTotal - (locations.length - kept.length), kept.length) : kept.length;

    return { ...rest, locations: kept, locationsTotal: total } as EngineFinding;
};

/** `C-` before the id the finding had in the report that saw it: that report's ids and this one's are separate series. */
const CARRIED_PREFIX = "C-";

/**
 * `json` with the run's carried findings appended to `findings`, each from the report of the check that last saw it (so with its
 * observation and fix) and marked `carried`, and the counts of the run's own totals. A carried finding's id is prefixed (`C-SEO3`)
 * and made unique, since it comes from another report's numbering. A run without carried findings, and a report that is not the
 * engine's shape, come back as they are.
 */
export const reportWithCarried = async (ctx: QueryCtx, run: Doc<"runs">, json: string): Promise<string> => {
    const carried = run.findings.filter((finding) => finding.lastSeenRunId !== undefined && finding.lastSeenAt !== undefined);

    if (carried.length === 0) {
        return json;
    }

    let parsed: unknown;

    try {
        parsed = JSON.parse(json);
    } catch {
        return json;
    }

    const report = parseEngineReport(parsed);

    if (report === undefined) {
        return json;
    }

    const cache: DetailsCache = new Map();
    const details = await Promise.all(carried.map(async (finding) => findingDetails(ctx, run, finding.key, cache)));
    const taken = new Set(report.findings.map((finding) => finding.id));
    const added = carried.map((finding, index): EngineFinding => {
        // Its pictures are kept under the run that saw it, which a share link of this run may not open and the history may have deleted: none are shown.
        const original = withRemainingPlaces(withoutImages(details[index] ?? keptFinding(finding)), finding);
        const mark: CarriedMark = { lastSeenAt: finding.lastSeenAt ?? 0, lastSeenRunId: String(finding.lastSeenRunId) };
        let id = `${CARRIED_PREFIX}${original.id}`;

        for (let suffix = 2; taken.has(id); suffix += 1) {
            id = `${CARRIED_PREFIX}${original.id}-${String(suffix)}`;
        }

        taken.add(id);

        return { ...original, anchor: finding.key, carried: mark, id };
    });
    const counts = run.counts ?? report.counts;

    return JSON.stringify({
        ...(isRecord(parsed) ? parsed : {}),
        counts: { ...report.counts, high: counts.high, low: counts.low, medium: counts.medium, total: counts.high + counts.low + counts.medium },
        findings: [...report.findings, ...added],
    });
};
