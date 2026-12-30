import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { isHtml } from "@/lib/site-check/scan/html";
import { incompleteFor, notTestedResult, startPage } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/** What the technical rules share: they judge the start page's response (headers, size, compression, TLS). */

interface StartOptions {
    /** The rule reads the markup: the start page must answer 200 with HTML that was not cut at the size limit. */
    needsHtml?: boolean;
}

/**
 * Runs a check on the start page response. When the start page did not answer, or cannot be judged (an error page, a
 * body cut at the size limit when the rule reads the markup), the rule reports `not-tested` and never a clean result.
 */
const withStartPage = (scan: HttpScan, evaluate: (start: PageResponse) => RuleResult[], options: StartOptions = {}): RuleResult[] => {
    const missed = incompleteFor(scan, ["start"]);
    const start = startPage(scan);

    if (!start || missed.length > 0) {
        return [notTestedResult([missed[0]?.url ?? scan.origin], missed[0]?.reason ?? "start-page")];
    }

    if (options.needsHtml === true && (start.status !== 200 || !isHtml(start))) {
        return [notTestedResult([start.finalUrl], "start-page")];
    }

    if (options.needsHtml === true && start.truncated === true) {
        return [notTestedResult([start.finalUrl], "truncated")];
    }

    return evaluate(start);
};

export type { StartOptions };
export { withStartPage };
