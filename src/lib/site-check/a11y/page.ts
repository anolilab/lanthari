import { AXE_VERSION, ruleMetadata } from "@/lib/site-check/a11y/axe-rules";
import type { A11yPage, A11yPageRole, A11yPass, AccessibilityScan } from "@/lib/site-check/a11y/types";
import type { NotRunReason } from "@/lib/site-check/http-types";

/** Builders for the parts of a scan that carry no results. Pure, so rule tests and the runner share them. */

const emptyPass = (): A11yPass => {
    return { inapplicable: 0, incomplete: [], passes: 0, ruleIds: [], violations: [] };
};

/**
 * A page the run did not scan. A failed run is never an empty clean page: it carries the reason, and the rules report
 * it as not tested. A `document` (a PDF, say) is never loaded as a page, so it has no reason code.
 */
const notScannedPage = (url: string, role: A11yPageRole, reason?: NotRunReason): A11yPage => {
    return { baseline: emptyPass(), reason, role, state: "not-scanned", url, wcag22: emptyPass() };
};

/**
 * A scan that stands in for one that did not come: the rules report each page check as not tested with the reason, never
 * as a run without findings. It holds the rule list of the axe version, so the coverage statement stays true, and no
 * facts about the information page, so nothing is reported about it.
 */
const missingAccessibilityScan = (reason: NotRunReason): AccessibilityScan => {
    return {
        axeVersion: AXE_VERSION,
        information: { authorityNamed: undefined, kind: "none", linkable: 0, linkedFrom: 0, truncated: false, url: undefined },
        notRun: reason,
        pages: [],
        rules: ruleMetadata(),
    };
};

export { emptyPass, missingAccessibilityScan, notScannedPage };
