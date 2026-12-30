/**
 * What `engine-measure.ts` makes of the engine's `diagnostics` (the answer of `POST /check`, `src/server/engine-diagnostics.ts`): the figures of one run,
 * the table of several, and the refusal of an engine address that is not one the script may call. The answer is read as `unknown`, so an engine from
 * before the diagnostics, or one that sends something else, gives no measurement and no crash.
 */

/** The figures of one run, in milliseconds, and the reason tally as `state:code` keys. */
export interface Measurement {
    accept: number;
    accessibilityMs: number;
    afterBrowserMs: number;
    gpc: number;
    headroomMs: number;
    none: number;
    pageSpeedMs: number;
    reasons: Record<string, number>;
    reject: number;
    totalMs: number;
}

const APP_DEV_PORT = "5173";

/** Why this engine address may not be called, or undefined. There is no default: the engine on the usual port may be somebody's own. */
export const engineUrlRefusal = (engineUrl: string | undefined): string | undefined => {
    if (engineUrl === undefined || engineUrl.trim() === "") {
        return "ENGINE_URL is not set. Name the engine to measure, for example ENGINE_URL=http://127.0.0.1:8090: there is no default, so a run never reaches an engine by accident.";
    }

    if (!URL.canParse(engineUrl)) {
        return "ENGINE_URL is not an address.";
    }

    return new URL(engineUrl).port === APP_DEV_PORT ? `ENGINE_URL points at port ${APP_DEV_PORT}, which is the app's development server and not an engine.` : undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const numberOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

const spanMs = (timeline: unknown, phase: string): number | undefined => {
    const span = Array.isArray(timeline) ? (timeline as unknown[]).find((entry) => isRecord(entry) && entry["phase"] === phase) : undefined;

    return isRecord(span) && numberOf(span["endMs"]) !== undefined && numberOf(span["startMs"]) !== undefined ? (span["endMs"] as number) - (span["startMs"] as number) : undefined;
};

/** The reason tally flattened to `state:code`, counts only. */
const reasonsOf = (value: unknown): Record<string, number> => {
    const flat: Record<string, number> = {};

    for (const [state, codes] of Object.entries(isRecord(value) ? value : {})) {
        for (const [code, count] of Object.entries(isRecord(codes) ? codes : {})) {
            if (typeof count === "number") {
                flat[`${state}:${code}`] = count;
            }
        }
    }

    return flat;
};

/** The figures of one run, or undefined when the answer holds no diagnostics in the shape the engine makes them. A phase that did not run counts as 0. */
export const measurementOf = (diagnostics: unknown): Measurement | undefined => {
    if (!isRecord(diagnostics) || numberOf(diagnostics["totalMs"]) === undefined || numberOf(diagnostics["headroomMs"]) === undefined || !isRecord(diagnostics["consent"])) {
        return undefined;
    }

    const { consent, timeline } = diagnostics;
    const stateMs = (state: string): number => numberOf(isRecord(consent) && isRecord(consent[state]) ? consent[state]["durationMs"] : undefined) ?? 0;

    return {
        accept: stateMs("accept"),
        accessibilityMs: spanMs(timeline, "accessibility") ?? 0,
        afterBrowserMs: spanMs(timeline, "after-browser") ?? 0,
        gpc: stateMs("gpc"),
        headroomMs: diagnostics["headroomMs"] as number,
        none: stateMs("none"),
        pageSpeedMs: spanMs(timeline, "page-speed") ?? 0,
        reasons: reasonsOf(diagnostics["reasons"]),
        reject: stateMs("reject"),
        totalMs: diagnostics["totalMs"] as number,
    };
};

const COLUMNS: ReadonlyArray<readonly [string, (run: Measurement) => number]> = [
    ["total", (run) => run.totalMs],
    ["none", (run) => run.none],
    ["reject", (run) => run.reject],
    ["accept", (run) => run.accept],
    ["gpc", (run) => run.gpc],
    ["a11y", (run) => run.accessibilityMs],
    ["speed", (run) => run.pageSpeedMs],
    ["after", (run) => run.afterBrowserMs],
    ["headroom", (run) => run.headroomMs],
];

const seconds = (ms: number): string => (ms / 1000).toFixed(1);

const median = (values: number[]): number => {
    const sorted = values.toSorted((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

const line = (cells: string[]): string => cells.join("  ");

/**
 * A row per run in seconds, then the median, the smallest and the largest, and the reasons of the finished report: the most any run had of each
 * (`state:code`), so `not-applicable` is never added to `not-tested`.
 */
export const tableOf = (runs: ReadonlyArray<Measurement>): string => {
    const rows = runs.map((run, index) => line([`run ${String(index + 1)}`, ...COLUMNS.map(([, read]) => seconds(read(run)))]));
    const summary = (label: string, pick: (values: number[]) => number): string => line([label, ...COLUMNS.map(([, read]) => seconds(pick(runs.map((run) => read(run)))))]);
    const keys = [...new Set(runs.flatMap((run) => Object.keys(run.reasons)))].toSorted();
    const reasons = keys.map((key) => `${key}  ${String(Math.max(...runs.map((run) => run.reasons[key] ?? 0)))}`);

    return [
        line(["run", ...COLUMNS.map(([name]) => name)]),
        ...rows,
        summary("median", median),
        summary("min", (values) => Math.min(...values)),
        summary("max", (values) => Math.max(...values)),
        "",
        "seconds; headroom = what is left of the check's limit; reasons: the most of any run",
        ...reasons,
    ].join("\n");
};
