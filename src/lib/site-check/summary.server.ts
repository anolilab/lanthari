import { readPages } from "@/lib/site-check/discover/inventory";
import type { PageFacts } from "@/lib/site-check/discover/page-facts";
import { pageFactsOf } from "@/lib/site-check/discover/page-facts";
import { sectionOf } from "@/lib/site-check/discover/sections";
import type { FetchOptions } from "@/lib/site-check/fetch.server";
import { scanSite } from "@/lib/site-check/fetch.server";
import type {
    CrawlerVisit,
    HttpScan,
    LegalPageOverrides,
    LinkReport,
    PageCounts,
    PageResponse,
    ReportedInventory,
    RobotsBlock,
} from "@/lib/site-check/http-types";
import linksAddress from "@/lib/site-check/links/marker";
import type { EvidenceHar } from "@/lib/site-check/report/evidence";
import type { ReportedConsentState, ReportedServices } from "@/lib/site-check/report/services";
import type { PolicyServicesReport } from "@/lib/site-check/rules/legal/services";
import { judgedPages } from "@/lib/site-check/rules/legal/shared";
import httpRules from "@/lib/site-check/rules/registry";
import { isHtml } from "@/lib/site-check/scan/html";
import { hostWithoutWww, identityOf, incompleteFor, isContentPage, urlKey } from "@/lib/site-check/scan/scan";
import type { Finding } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * What a visitor gets from a check: the findings, and the checks that could not be made, each with its reason. It is the
 * answer of every check of the site, whichever rules produced the results, and so it sits beside the page loader, not in it.
 */

/** What the visitor gets: the findings, and the checks that could not be made, each with its reason. */
interface SiteCheckSummary {
    /** The visit under AI crawlers' names this check made, for the service to keep. Not part of the report; missing when none was made. */
    crawlerVisit?: CrawlerVisit | undefined;
    /** Evidence artifacts built from the browser capture for the service to store beside the report. Not part of the report. */
    evidence?: { hars: EvidenceHar[] } | undefined;
    findings: Finding[];
    /** The site's page list and which of its pages this check read, for the service to rotate through. Not part of the report. */
    inventory?: ReportedInventory | undefined;
    /** What the link check asked and found, for the service's link list. Not part of the report. Only a service run has it. */
    links?: LinkReport | undefined;
    /** Results with the state `not-tested` or `not-applicable`. They never count as findings. */
    notTested: Finding[];
    /** What the pages that were read say of themselves (title, robots, canonical, tracking, legal text), for the service's change alerts. Not part of the report. Only a service run has it. */
    pageFacts?: PageFacts | undefined;
    /** How much of the site the check read, as counts. */
    pages: PageCounts;
    /** The number of pages that answered. */
    pagesChecked: number;
    /** The legal page addresses the site's owner named, when a check read them; they are part of the report as a note. */
    ownerLegalPages?: LegalPageOverrides | undefined;
    /** The privacy policy compared with the services the start page called, structured for the report's section. */
    policyServices?: PolicyServicesReport | undefined;
    /** What the start page loaded before and after each consent choice the browser captured; part of the report when the browser step ran. */
    consentStates?: ReportedConsentState[] | undefined;
    /** The third-party hosts the start page called before any click, by service. Only the service's run has it (the command line has no browser); it is part of the report. */
    services?: ReportedServices | undefined;
    /** The host of the start page after redirects, or the requested host when it did not answer. */
    site: string;
    /** The host name the start address leads to when that is another website (`other-site`): nothing of it was read, and the one result says so. */
    elsewhere?: string | undefined;
    /** Set when a check that follows robots.txt was kept from the start page by the site's file after the gate saw it answer (`HttpScan.robotsBlocked`): nothing was read, and the findings are none. */
    robotsBlocked?: RobotsBlock | undefined;
    /** False when the start page did not answer: the findings then say nothing about the site. */
    startLoaded: boolean;
}

/** The counts of a scan: the page list's size, the distinct pages read, the pages chosen but not got to, and the sections. */
const countPages = (scan: HttpScan): PageCounts => {
    const read = readPages(scan.pages);
    const readKeys = new Set(read.map((page) => urlKey(page.url)));
    const sections = new Set(scan.inventory?.urls.map((entry) => entry.section) ?? read.map((page) => sectionOf(page.finalUrl)));

    return {
        known: scan.inventory?.urls.length ?? readKeys.size,
        notReached: scan.notReached?.length ?? 0,
        read: scan.inventory?.read.length ?? readKeys.size,
        sections: sections.size,
    };
};

/** A page that answers 404 or 410 has no findings any more: it counts as judged, so what was found on it is gone. */
const GONE = new Set([404, 410]);

/**
 * The addresses of the pages whose findings this check could settle: the pages a rule judged and the pages that are gone. A sitemap
 * address that was only asked for its status is not among them: its content was not read. Written as in a finding's `page`. A page's links
 * have an address of their own (`links/marker.ts`), listed when the link check answered every address it chose for the page.
 */
const judgedAddresses = (scan: HttpScan): string[] => {
    const judged = judgedPages(scan).pages;
    // A page read under two addresses of one page (`/p` and `/p?locale=de`) is judged once, by the first; the other address is as judged as it is, so a finding an earlier check made about it can close.
    const identities = new Set(judged.map((page) => identityOf(page)));
    const twins = scan.pages.filter(
        (page) => isContentPage(page) && page.status === 200 && page.truncated !== true && isHtml(page) && identities.has(identityOf(page)),
    );

    return [
        ...new Set([
            ...judged.map((page) => page.finalUrl),
            ...twins.map((page) => page.finalUrl),
            ...scan.pages.filter((page) => isContentPage(page) && page.role !== undefined && GONE.has(page.status)).map((page) => page.finalUrl),
            // After the pages, so a long list cuts a marker, never a page. A page's links are judged when the check asked for all it chose.
            ...(scan.linkCheck?.pages ?? []).filter((entry) => entry.isCovered).map((entry) => linksAddress(entry.page)),
        ]),
    ];
};

const isNotTested = (finding: Finding): boolean => finding.state === "not-tested" || finding.state === "not-applicable";

/**
 * The address a finding's page was listed or requested under: the page list's own spelling when it holds the page (matched by
 * `urlKey`, which ignores the scheme, `www.`, a trailing slash and the case of the host), else the address the page was asked for.
 * A page that redirects (`/p1` to `/p1-new`, or `http` to `https`) is read under its listed address and found at its final one; the
 * service keeps the page list by the first. Undefined for a finding without a page, or one whose page this scan did not read.
 */
const listedAsOf = (scan: HttpScan, page: string): string | undefined => {
    const pageKey = urlKey(page);
    const matches = (entry: PageResponse): boolean =>
        entry.finalUrl === page || (pageKey !== undefined && (urlKey(entry.finalUrl) === pageKey || urlKey(entry.url) === pageKey));
    // The page a rule judged is one that was read as content; a status check of the same address says the same.
    const read = readPages(scan.pages).find((entry) => matches(entry)) ?? scan.pages.find((entry) => matches(entry));

    if (read === undefined) {
        return undefined;
    }

    const requested = urlKey(read.url);

    return scan.inventory?.urls.find((entry) => requested !== undefined && urlKey(entry.url) === requested)?.url ?? read.url;
};

/** The findings with the address their page was listed under, where that is not the address of the finding's page. */
const withListedAs = (scan: HttpScan, findings: ReadonlyArray<Finding>): Finding[] =>
    findings.map((finding) => {
        const listed = finding.page === undefined ? undefined : listedAsOf(scan, finding.page);

        return listed === undefined ? finding : { ...finding, listedAs: listed };
    });

/**
 * What the visitor gets from a scan and the results of any rules that ran on it: the findings, and the checks that could
 * not be made, each with its reason.
 */
const summariseScan = (
    scan: HttpScan,
    results: ReadonlyArray<Finding>,
    judgedBy?: { a11yScanned?: string[] | undefined; ruleJudged?: Record<string, string[]> | undefined },
): SiteCheckSummary => {
    const start = scan.pages.find((page) => page.role === "start");
    const elsewhere = incompleteFor(scan, ["start"]).find((entry) => entry.reason === "other-site");

    return {
        ...(elsewhere !== undefined && { elsewhere: elsewhere.host ?? "" }),
        findings: withListedAs(
            scan,
            results.filter((finding) => !isNotTested(finding)),
        ),
        inventory:
            scan.inventory === undefined
                ? undefined
                : {
                      ...scan.inventory,
                      judged: judgedAddresses(scan),
                      ...(judgedBy?.a11yScanned !== undefined && { a11yScanned: judgedBy.a11yScanned }),
                      ...(judgedBy?.ruleJudged !== undefined && { ruleJudged: judgedBy.ruleJudged }),
                  },
        links: scan.linkCheck?.report,
        notTested: results.filter((finding) => isNotTested(finding)),
        pageFacts: pageFactsOf(scan),
        pages: countPages(scan),
        pagesChecked: scan.pages.length,
        site: hostWithoutWww(start ? new URL(start.finalUrl).hostname : new URL(scan.origin).hostname),
        startLoaded: start !== undefined,
    };
};

/** The rules that read a plain HTTP scan alone. */
const searchAndTechnicalRules = httpRules.filter((rule) => rule.group === "seo" || rule.group === "technical");

/**
 * Runs the search and technical checks on a site. Never returns page content beyond what the rules put into their
 * values: identifiers, counts, measured values and at most one short quote per result.
 */
const runSearchAndTechnicalChecks = async (origin: string, options: FetchOptions = {}): Promise<SiteCheckSummary> => {
    const scan = await scanSite(origin, options);

    return summariseScan(scan, runRules(searchAndTechnicalRules, scan));
};

export type { SiteCheckSummary };
export { judgedAddresses, listedAsOf, runSearchAndTechnicalChecks, searchAndTechnicalRules, summariseScan };
