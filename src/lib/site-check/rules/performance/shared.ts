import type { PerformanceMetrics, PerformanceScan } from "@/lib/site-check/performance/types";
import type { Basis, RuleResult, Severity } from "@/lib/site-check/types";

/**
 * What the page speed rules share: the thresholds, the numbers as text in both languages, and the walk over the measured
 * pages. The numbers come from a lab load of each page (`performance/measure-page.server.ts`), so they are never a code
 * span: they change from run to run, and a code span would make every run a new finding (`report/anchor.ts`).
 */

/** The limits above which a number counts as slow, and the ones above which it counts as very slow, in the unit of each number. */
const LIMITS = {
    /** Total blocking time in milliseconds: one lab load, so low above the first limit and medium above the second, never high. */
    blocking: { low: 200, medium: 600 },
    /** Largest contentful paint in milliseconds. */
    largestPaint: { high: 4000, medium: 2500 },
    /** Cumulative layout shift. */
    layoutShift: { high: 0.25, medium: 0.1 },
    /** Time to first byte in milliseconds. */
    responseStart: { low: 800, medium: 1800 },
    /** Bytes transferred. */
    weight: { low: 3 * 1024 * 1024, medium: 6 * 1024 * 1024 },
} as const;

/** An image over this size delivered more than 1.5 times wider than shown counts as oversized. */
const IMAGE_MIN_KB = 100;

const BASIS: Basis = {
    kind: "convention",
    reference: "Üblicher Maßstab für schnelles und langsames Laden einer Seite auf dem Handy, im Labor gemessen",
    referenceEn: "Customary yardstick for a fast and a slow page load on a phone, measured in a lab",
};

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/** Seconds with one decimal, with the point, for the English text. */
const seconds = (ms: number): string => (ms / 1000).toFixed(1);

/** Seconds with one decimal, with the comma, for the German text. */
const secondsDe = (ms: number): string => seconds(ms).replace(".", ",");

const shift = (value: number): string => value.toFixed(3);

const shiftDe = (value: number): string => shift(value).replace(".", ",");

const megabytes = (bytes: number): string => (bytes / BYTES_PER_MB).toFixed(1);

const megabytesDe = (bytes: number): string => megabytes(bytes).replace(".", ",");

const kilobytes = (bytes: number): number => Math.round(bytes / BYTES_PER_KB);

/** The pages that were measured, with their numbers. A page that was not measured is the business of `performance-page-not-measured`. */
const measuredPages = (scan: PerformanceScan): { metrics: PerformanceMetrics; url: string }[] =>
    scan.pages.flatMap((page) => (page.state === "measured" ? [{ metrics: page.metrics, url: page.url }] : []));

/** The severity of a value against two limits, or undefined when it is under both. The first limit is the lower. */
const tier = (value: number, limits: { high: number; medium: number }): Severity | undefined => {
    if (value > limits.high) {
        return "high";
    }

    return value > limits.medium ? "medium" : undefined;
};

/** The same for a rule whose two tiers are low and medium. */
const lowTier = (value: number, limits: { low: number; medium: number }): Severity | undefined => {
    if (value > limits.medium) {
        return "medium";
    }

    return value > limits.low ? "low" : undefined;
};

/** One result per measured page that `judge` gives a severity to, with the values `values` makes for it. */
const perPage = (
    scan: PerformanceScan,
    judge: (metrics: PerformanceMetrics) => Severity | undefined,
    values: (metrics: PerformanceMetrics, url: string) => RuleResult["values"],
): RuleResult[] =>
    measuredPages(scan).flatMap(({ metrics, url }): RuleResult[] => {
        const severity = judge(metrics);

        return severity === undefined ? [] : [{ severity, state: "found", values: values(metrics, url) }];
    });

export {
    BASIS,
    BYTES_PER_KB,
    IMAGE_MIN_KB,
    kilobytes,
    LIMITS,
    lowTier,
    measuredPages,
    megabytes,
    megabytesDe,
    perPage,
    seconds,
    secondsDe,
    shift,
    shiftDe,
    tier,
};
