import type { PerformanceScan } from "@/lib/site-check/performance/types";
import performanceClsHigh from "@/lib/site-check/rules/performance/cls-high";
import performanceFramesNotLoaded from "@/lib/site-check/rules/performance/frames-not-loaded";
import performanceImagesBroken from "@/lib/site-check/rules/performance/images-broken";
import performanceImagesOversized from "@/lib/site-check/rules/performance/images-oversized";
import performanceLcpSlow from "@/lib/site-check/rules/performance/lcp-slow";
import performanceMeasurementCapped from "@/lib/site-check/rules/performance/measurement-capped";
import performancePageHeavy from "@/lib/site-check/rules/performance/page-heavy";
import performancePageNotMeasured from "@/lib/site-check/rules/performance/page-not-measured";
import performanceTbtHigh from "@/lib/site-check/rules/performance/tbt-high";
import performanceTtfbSlow from "@/lib/site-check/rules/performance/ttfb-slow";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule that runs on a page speed measurement. Kept apart from the HTTP registry because the input type differs. */
const performanceRules: ReadonlyArray<RuleDefinition<PerformanceScan>> = [
    performanceLcpSlow,
    performanceClsHigh,
    performanceTbtHigh,
    performancePageHeavy,
    performanceImagesBroken,
    performanceImagesOversized,
    performanceTtfbSlow,
    performancePageNotMeasured,
    performanceFramesNotLoaded,
    performanceMeasurementCapped,
];

export default performanceRules;
