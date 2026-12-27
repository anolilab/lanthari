import type { NotRunReason } from "@/lib/site-check/http-types";

/**
 * What the page speed measurement hands to the rules: one entry per page, measured or not. A page that was not measured
 * carries the reason, and the rules report it as not tested, never as a page without findings.
 */

type PerformancePageRole = "pinned" | "start";

/** The kinds of file the transferred bytes are counted by. */
type ByteKind = "document" | "font" | "image" | "other" | "script" | "style";

/** One of the largest images of a page, with whether it was delivered much larger than it is shown. */
interface PerformanceImage {
    /** Bytes transferred for it. */
    bytes: number;
    /** True when it is over 100 KB and its delivered width is more than 1.5 times the width it is shown at. */
    isOversized: boolean;
    /** The file name without its path and query, cut short. Plain text, never a code span. */
    name: string;
    /** The image's width in pixels as delivered. */
    naturalWidth: number;
    /** The width in device pixels the image is shown at, 0 when it is not shown. */
    shownWidth: number;
}

/** The images of a page that did not load because their address answered with an error. */
interface BrokenImages {
    count: number;
    /** The file name of the first of them, in code-point order, without its path and query. Plain text, never a code span. */
    name: string;
    /** The status its address answered with. */
    status: number;
}

/** What was measured on one page, in milliseconds, bytes and the unit-less shift score. */
interface PerformanceMetrics {
    /** Images the page shows whose address answered 404, 410 or a server error. Missing in a ticket sealed before this was recorded, which says nothing about them. */
    brokenImages?: BrokenImages | undefined;
    /** Bytes transferred by kind. */
    bytes: Record<ByteKind, number>;
    /** Cumulative layout shift: the largest session window of shifts without recent input. */
    cls: number;
    /** First contentful paint, or undefined when the page painted no content. */
    fcp: number | undefined;
    /** The largest images by bytes, at most three. */
    images: PerformanceImage[];
    /** Largest contentful paint, or undefined when the page reported none. */
    lcp: number | undefined;
    /** What the largest element was, in plain words: the tag name and the file name when it is an image. */
    lcpElement: string;
    /** Number of requests the page made. */
    requests: number;
    /** Total blocking time: the part of each long task over 50 ms between first contentful paint and the moment the page was read, two seconds after its network went quiet. Missing when the page never painted. */
    tbt?: number;
    /** Bytes transferred in total. */
    totalBytes: number;
    /** Time to first byte of the document, from the start of the navigation. */
    ttfb: number | undefined;
}

/**
 * Frames inside a page that the check did not load (`refuseFrames` of the guard): it refuses every frame, so what a frame fetches, runs and shifts
 * is missing from what the page showed.
 */
interface PerformanceFrames {
    /** How many frame documents were refused. */
    count: number;
    /** The hosts of the first few of them. */
    hosts: string[];
}

type PerformancePage =
    | {
          /** Missing when the page had no frame, and in a ticket sealed before this was recorded. */
          frames?: PerformanceFrames | undefined;
          /** True when the page asked for more hosts or made more requests than the check keeps, so its bytes and files are incomplete. Missing otherwise, and in an older ticket. */
          isCapped?: boolean | undefined;
          metrics: PerformanceMetrics;
          role: PerformancePageRole;
          state: "measured";
          url: string;
      }
    | { reason: NotRunReason; role: PerformancePageRole; state: "not-measured"; url: string };

interface PerformanceScan {
    /** Why no page could be measured at all (no browser, the start page did not load), when that is so. */
    notRun?: NotRunReason | undefined;
    pages: PerformancePage[];
}

/**
 * The most pages one check measures: the start page and up to four pinned pages. A page takes 7 to 9 seconds on a phone over
 * slow 4G, so more would not fit into the time a check has.
 */
const MAX_PERFORMANCE_PAGES = 5;

export type { BrokenImages, ByteKind, PerformanceFrames, PerformanceImage, PerformanceMetrics, PerformancePage, PerformancePageRole, PerformanceScan };
export { MAX_PERFORMANCE_PAGES };
