/**
 * What a recorded manual result means: when it is due again, and how the results add up for a screen or a report. Plain
 * functions with no imports besides the criteria list, so the browser and the tests can take them.
 *
 * A manual result is a person's statement about one criterion on one website. It is never added to the engine's counts: the
 * engine's numbers describe what the automated rules saw, and the summary below is a separate thing with its own words.
 */
import type { ManualCriterion } from "./manual-criteria.js";
import { MANUAL_CRITERIA, MANUAL_IDS } from "./manual-criteria.js";

export type ManualResult = "fail" | "not-applicable" | "pass";

/** How many months a result stays current (plan 022, decision 4). After that it shows as due again. */
export const VALID_MONTHS = 12;

/** When a result recorded at `testedAt` is due again: twelve calendar months later, in UTC. */
export const dueAt = (testedAt: number): number => {
    const date = new Date(testedAt);

    date.setUTCMonth(date.getUTCMonth() + VALID_MONTHS);

    return date.getTime();
};

export const isDue = (testedAt: number, now: number): boolean => now >= dueAt(testedAt);

export interface ManualRow {
    criterion: string;
    note?: string | null | undefined;
    pagePath?: string | null | undefined;
    result: ManualResult;
    testedAt: number;
}

export interface ManualFailure {
    criterion: ManualCriterion;
    /** The result is older than {@link VALID_MONTHS}: it still stands until the criterion is tested again. */
    due: boolean;
    testedAt: number;
}

export interface ManualSummary {
    /** Results older than {@link VALID_MONTHS}. */
    due: number;
    failed: ManualFailure[];
    /** The newest `testedAt`, when anything was tested. */
    lastTestedAt?: number | undefined;
    /** The criteria that have a result, current or due. */
    tested: number;
    total: number;
}

/**
 * The counts for the page and the report. Only criteria that are in the list count: a row for a criterion that has since
 * left it (a new axe-core version automated it) is kept in the table and ignored here.
 */
export const summarize = (rows: readonly ManualRow[], now: number): ManualSummary => {
    const own = rows.filter((row) => MANUAL_IDS.has(row.criterion));
    const failed = own
        .filter((row) => row.result === "fail")
        .map((row): ManualFailure => ({ criterion: MANUAL_CRITERIA.find((entry) => entry.id === row.criterion) as ManualCriterion, due: isDue(row.testedAt, now), testedAt: row.testedAt }))
        .sort((a, b) => MANUAL_CRITERIA.indexOf(a.criterion) - MANUAL_CRITERIA.indexOf(b.criterion));
    const lastTestedAt = own.reduce<number | undefined>((latest, row) => (latest === undefined || row.testedAt > latest ? row.testedAt : latest), undefined);

    return { due: own.filter((row) => isDue(row.testedAt, now)).length, failed, lastTestedAt, tested: own.length, total: MANUAL_CRITERIA.length };
};
