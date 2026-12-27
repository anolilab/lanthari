/**
 * How many of a site's runs `runs.list` answers at once, and how the site page walks back through the rest.
 *
 * A plan keeps a site's runs for up to two years (a daily Agency site: 730 runs), and during the grace after a downgrade the customer
 * downloads them one by one, so no run may be out of reach. One answer holds at most `RUNS_PAGE_MAX` runs (the newest first); the older
 * ones come with `before`, the start time of the oldest run already seen. The page shows `RUNS_PAGE` more each time a person asks, and
 * fetches one run beyond what it shows, so it knows whether older ones exist.
 */

/** What `runs.list` answers when no limit is sent: the newest runs every caller has always got. */
export const RUNS_DEFAULT = 30;
/** The most runs one answer holds. A larger limit is cut to this; the rest is reached with `before`. */
export const RUNS_PAGE_MAX = 100;
/** How many more runs each press of "Ältere Prüfungen anzeigen" shows. */
export const RUNS_PAGE = 30;

/** The limit a call asks for: a whole number of at least 1, cut to `RUNS_PAGE_MAX`; none sent is `RUNS_DEFAULT`. Null for anything else (0, a negative, a fraction, NaN, infinity). */
export const runsLimit = (limit: number | undefined): number | null => {
    if (limit === undefined) {
        return RUNS_DEFAULT;
    }

    return Number.isInteger(limit) && limit >= 1 ? Math.min(limit, RUNS_PAGE_MAX) : null;
};

/** Whether `before` can be a cursor: a finite time. Anything else is refused rather than read as "from the start". */
export const isRunCursor = (before: number): boolean => Number.isFinite(before);

/** How many runs the page asks for to show `shown` of them: one more, to tell whether older ones exist. */
export const runsToFetch = (shown: number): number => Math.min(shown + 1, RUNS_PAGE_MAX);

/** Whether older runs than the `shown` ones exist: the answer held more than is shown. */
export const hasOlderRuns = (fetched: number, shown: number): boolean => fetched > shown;

/** The cursor that continues behind `runs` (newest first): the start of the oldest one, or undefined for none. */
export const olderThan = (runs: readonly { startedAt: number }[]): number | undefined => runs.at(-1)?.startedAt;

/** The runs of `a` and `b`, each once, newest first. */
export const mergeRuns = <T extends { _id: string; startedAt: number }>(a: readonly T[], b: readonly T[]): T[] => {
    const seen = new Set<string>();

    return [...a, ...b].filter((run) => !seen.has(run._id) && seen.add(run._id)).toSorted((x, y) => y.startedAt - x.startedAt);
};

/** What the site page shows: the live newest runs (the first `RUNS_PAGE` of the one-more answer) and the older ones read since, newest first. */
export const historyOf = <T extends { _id: string; startedAt: number }>(live: readonly T[], older: readonly T[]): T[] => mergeRuns(live.slice(0, RUNS_PAGE), older);

/**
 * Whether the button is offered: before any press, when the live answer held one more than is shown; after a press, until a page came back short.
 * The live answer always asks for the same number of runs, so a check that finishes while the page is open changes nothing here.
 */
export const moreRuns = (liveLength: number, olderLength: number, done: boolean): boolean => (olderLength > 0 ? !done : hasOlderRuns(liveLength, RUNS_PAGE));
