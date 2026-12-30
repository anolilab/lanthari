import type { NotRunReason } from "@/lib/site-check/http-types";
import type { PerformanceScan } from "@/lib/site-check/performance/types";

/**
 * A measurement that stands in for one that did not come: the rules report the page speed as not tested with the reason,
 * never as a run without findings.
 */
const missingPerformanceScan = (reason: NotRunReason): PerformanceScan => {
    return { notRun: reason, pages: [] };
};

export default missingPerformanceScan;
