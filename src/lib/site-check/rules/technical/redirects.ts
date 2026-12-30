import type { HttpScan, IncompleteRequest, PageResponse } from "@/lib/site-check/http-types";
import { incompleteFor, notTestedResult, pagesWithRole, startPage } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/** What the redirect rules share: the start page and the host and scheme variants the fetcher probed. */

const UNFINISHED = new Set<IncompleteRequest["reason"]>(["deadline", "page-not-read", "redirects", "timeout"]);

/** A probe that ran out of time, never reached an end (a redirect loop) or was not asked for because robots.txt closes it (`page-not-read`). A probe that failed for another reason (no such host, refused) shows no variant, which is fine. */
const timedOutProbes = (scan: HttpScan): IncompleteRequest[] => incompleteFor(scan, ["probe"]).filter((entry) => UNFINISHED.has(entry.reason));

/** The pages whose redirects are judged: the start page and every probe that answered. */
const redirectPages = (scan: HttpScan): PageResponse[] => {
    const start = startPage(scan);

    return [...(start ? [start] : []), ...pagesWithRole(scan, "probe")];
};

const hopsOf = (page: PageResponse): number => page.chain?.length ?? 0;

/** The number of redirects from which a chain counts as long. A convention: no source states a number. */
const LONG_CHAIN = 3;

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname : url);

/** The addresses of a redirect chain in order, from the requested one to the final one. */
const chainUrls = (page: PageResponse): string[] => [...(page.chain ?? []).map((hop) => hop.url), page.finalUrl];

/** The hosts of a redirect chain in order, from the requested one to the final one. */
const chainHosts = (page: PageResponse): string[] => chainUrls(page).map((url) => hostOf(url));

/**
 * Adds one not-tested result when probes ran out of time, so a clean list never hides a probe that did not finish.
 * `scheme` limits the probes to the ones that start with it, for example `https:`.
 */
const withUnfinishedProbes = (scan: HttpScan, found: RuleResult[], scheme = ""): RuleResult[] => {
    const missed = timedOutProbes(scan).filter((entry) => entry.url.startsWith(scheme));

    return missed.length > 0
        ? [
              ...found,
              notTestedResult(
                  missed.map((entry) => entry.url),
                  missed[0]?.reason ?? "timeout",
              ),
          ]
        : found;
};

export { chainHosts, chainUrls, hopsOf, hostOf, LONG_CHAIN, redirectPages, timedOutProbes, withUnfinishedProbes };
