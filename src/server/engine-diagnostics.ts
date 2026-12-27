import type { ConsentState } from "@/lib/site-check/snapshot";
import type { NoteValue, Span, TimelineData } from "@/lib/site-check/timeline";

/**
 * What the engine says of where a check's time went, in `diagnostics` of its answer, next to the report and never inside it (the stored report
 * is the same with or without it, and the service ignores the field). Durations, counts, reason codes and the limits in force: nothing of the
 * site, not its address and not a word of its pages.
 */

/** The constants that bound a check, as the engine runs with them, so a note can show the budgets without reading the code. */
interface CheckLimits {
    AFTER_BROWSER_RESERVE_MS: number;
    CHECK_LIMIT_MS: number;
    CONSENT_WINDOW_MS: number;
    MIN_STATE_MS: number;
    STATE_BUDGET_MS: number;
}

/** What every answer with diagnostics holds: the phases, the counts and the memory of this process. */
interface BatchDiagnostics {
    counts: TimelineData["counts"];
    memory: TimelineData["memory"];
    timeline: Span[];
    totalMs: number;
}

interface CheckDiagnostics extends BatchDiagnostics {
    /**
     * The four consent states, each with the budget it started with, whether the window shortened it, its start as an offset from the start of the browser
     * steps, how long it ran, how it ended (`captured` or the reason code) and how many of its waits the time left cut short; or `skipped` with the
     * reason code (`deadline`: the window had too little left; `not-started`: the steps before it stopped or no browser was asked for).
     */
    consent: Record<ConsentState, Record<string, NoteValue>>;
    headroomMs: number;
    limits: CheckLimits;
    /** The budgets the steps were given (`budgets`, `page-speed`) and other figures noted by name. */
    notes: Record<string, Record<string, NoteValue>>;
    /** The `not-tested` and `not-applicable` rows of the finished report counted by reason code, state first; a row without a code is `(no-code)`. */
    reasons: Record<string, Record<string, number>>;
    usedShareOfLimit: number;
}

const NO_CODE = "(no-code)";

/** The rows of a finished report's `notTested` counted by state, then reason code. A value that is no report counts nothing. */
const reasonTallyOf = (report: unknown): Record<string, Record<string, number>> => {
    const rows =
        typeof report === "object" && report !== null && "notTested" in report && Array.isArray(report.notTested) ? (report.notTested as unknown[]) : [];
    const tally: Record<string, Record<string, number>> = {};

    for (const row of rows) {
        if (typeof row !== "object" || row === null || !("state" in row) || typeof row.state !== "string") {
            continue;
        }

        const code = "reasonCode" in row && typeof row.reasonCode === "string" ? row.reasonCode : NO_CODE;
        const ofState = (tally[row.state] ??= {});

        ofState[code] = (ofState[code] ?? 0) + 1;
    }

    return tally;
};

const batchDiagnosticsOf = ({ counts, memory, spans, totalMs }: TimelineData): BatchDiagnostics => ({ counts, memory, timeline: spans, totalMs });

const consentStateOf = ({ counts, notes, spans }: TimelineData, state: ConsentState): Record<string, NoteValue> => {
    const note = notes[`consent:${state}`];
    const span = spans.find((entry) => entry.phase === `consent:${state}`);

    return note === undefined
        ? { skipped: "not-started", waitsCutShort: 0 }
        : {
              ...note,
              ...(span !== undefined && { durationMs: span.endMs - span.startMs, startMs: span.startMs }),
              waitsCutShort: counts[`wait-cut:${state}`] ?? 0,
          };
};

const consentOf = (data: TimelineData): CheckDiagnostics["consent"] => ({
    accept: consentStateOf(data, "accept"),
    gpc: consentStateOf(data, "gpc"),
    none: consentStateOf(data, "none"),
    reject: consentStateOf(data, "reject"),
});

const buildCheckDiagnostics = (data: TimelineData, limits: CheckLimits, report: unknown): CheckDiagnostics => ({
    ...batchDiagnosticsOf(data),
    consent: consentOf(data),
    headroomMs: limits.CHECK_LIMIT_MS - data.totalMs,
    limits,
    notes: Object.fromEntries(Object.entries(data.notes).filter(([name]) => !name.startsWith("consent:"))),
    reasons: reasonTallyOf(report),
    usedShareOfLimit: data.totalMs / limits.CHECK_LIMIT_MS,
});

/**
 * The one line a finished check or batch leaves on the engine's standard output, for the platform's log: JSON, so a log search can read the fields.
 * It holds the route, how it ended (`ok`, or a fixed code such as `browser_unavailable`, or `error:<name>` for a check that threw), the site's host name
 * (never a path or a query), the total milliseconds, the time of each phase summed by name (phases that run side by side add up to more than the total),
 * the number of browser launches and, for a check, the report's `not-tested` and `not-applicable` rows counted by reason code. Nothing else of the
 * site or of its pages. A check that threw has no timeline to read: its line has the host, the outcome and the total.
 */
const checkLogLineOf = (
    route: "accessibility" | "check",
    url: string,
    ms: number,
    diagnostics: (BatchDiagnostics & { reasons?: CheckDiagnostics["reasons"] }) | undefined,
    outcome = "ok",
): string => {
    const phasesMs: Record<string, number> = {};
    const timeline = diagnostics?.timeline ?? [];

    for (const { endMs, phase, startMs } of timeline) {
        phasesMs[phase] = (phasesMs[phase] ?? 0) + (endMs - startMs);
    }

    return JSON.stringify({
        event: `engine.${route}`,
        host: URL.canParse(url) ? new URL(url).hostname : "(invalid)",
        launches: timeline.filter(({ phase }) => phase === "browser-launch").length,
        ms,
        outcome,
        phasesMs,
        ...(diagnostics?.reasons !== undefined && { reasons: diagnostics.reasons }),
    });
};

export type { BatchDiagnostics, CheckDiagnostics, CheckLimits };
export { batchDiagnosticsOf, buildCheckDiagnostics, checkLogLineOf, reasonTallyOf };
