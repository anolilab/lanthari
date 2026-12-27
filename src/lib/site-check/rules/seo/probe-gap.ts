import type { HttpScan, NotRunReason, PageResponse, PageRole } from "@/lib/site-check/http-types";
import { incompleteFor, notTestedResult, pagesWithRole, startPage } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * What the favicon and the not-found rule share: the request the scan made for a probe, or why the rule has nothing to judge.
 * A probe that was not made (a scan that does not ask for it, a start page that landed on another site) gives no result at all,
 * and one that failed or was refused gives a `not-tested` result, never a clean one or a finding.
 */

/** A status that says the address does not exist. */
const GONE = new Set([404, 410]);

/** The reason a status that says nothing about the probe is not tested: the site refused or limited the request, or answered with an error. */
const reasonOfStatus = (status: number): NotRunReason => {
    if (status === 429) {
        return "rate-limited";
    }

    return status === 401 || status === 403 ? "blocked" : "error";
};

type Probe = { page: PageResponse; state: "answered" } | { result: RuleResult | undefined; state: "none" };

/** The start page is the base of both probes: without a page that answered 200 there is no site to ask about. */
const probeOf = (scan: HttpScan, role: PageRole): Probe => {
    const start = startPage(scan);

    if (start === undefined || start.status !== 200) {
        // A start page that was not read says why (the rate limit, a bot challenge, the redirects, the time), as the other rules that read it do.
        const missed = start === undefined ? incompleteFor(scan, ["start"])[0] : undefined;

        return { result: notTestedResult([missed?.url ?? start?.finalUrl ?? scan.origin], missed?.reason ?? "start-page"), state: "none" };
    }

    const missed = incompleteFor(scan, [role]);

    if (missed.length > 0) {
        return { result: notTestedResult([missed[0]?.url ?? scan.origin], missed[0]?.reason ?? "unknown"), state: "none" };
    }

    const [page] = pagesWithRole(scan, role);

    return page === undefined ? { result: undefined, state: "none" } : { page, state: "answered" };
};

export { GONE, probeOf, reasonOfStatus };
