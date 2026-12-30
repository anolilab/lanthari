import { withBatchPages } from "@/lib/site-check/a11y/batch-pages";
import accessibilityScanFromTicket from "@/lib/site-check/a11y/from-ticket";
import type { OverlaysSeen } from "@/lib/site-check/a11y/overlay";
import { overlaysOf } from "@/lib/site-check/a11y/overlay";
import type { A11yPage, AccessibilityScan } from "@/lib/site-check/a11y/types";
import consentCaptureFromTickets from "@/lib/site-check/capture/from-tickets";
import { browserMixedContentOf } from "@/lib/site-check/capture/mixed-content";
import { browserLibrariesOf } from "@/lib/site-check/capture/page-libraries";
import { browserTextOf } from "@/lib/site-check/capture/page-text";
import type { DnsClient } from "@/lib/site-check/domain/mail.server";
import { lookupMailRecords } from "@/lib/site-check/domain/mail.server";
import { hasMailExchanger } from "@/lib/site-check/rules/technical/mail";
import { lookupDomainRecords } from "@/lib/site-check/domain/records.server";
import type { FetchOptions } from "@/lib/site-check/fetch.server";
import { FULL_SCAN, scanSite } from "@/lib/site-check/fetch.server";
import { allowsOfScan } from "@/lib/site-check/discover/robots-gate.server";
import { visitCrawlers } from "@/lib/site-check/probe/ai-crawler-visit.server";
import { PROBES_BUDGET_MS, probeAiScan } from "@/lib/site-check/probe/ai-files.server";
import { probeScan } from "@/lib/site-check/probe/exposed-files.server";
import { probeScriptScan } from "@/lib/site-check/probe/script-secrets.server";
import type { CrawlerVisit, DomainExpiry, LegalPageOverrides } from "@/lib/site-check/http-types";
import { readOwnerLegalPages } from "@/lib/site-check/legal/pages";
import { policyServicesOf } from "@/lib/site-check/rules/legal/services";
import type { LinkCheckOptions } from "@/lib/site-check/links/check.server";
import { checkLinks } from "@/lib/site-check/links/check.server";
import { loggedInScanFromTicket } from "@/lib/site-check/login/from-ticket";
import type { LoginStepInput } from "@/lib/site-check/login/from-ticket";
import performanceScanFromTicket from "@/lib/site-check/performance/from-ticket";
import { judgedByRule } from "@/lib/site-check/rules/a11y/probe-shared";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import aiRules from "@/lib/site-check/rules/ai/registry";
import consentRules from "@/lib/site-check/rules/consent/registry";
import cookieRules from "@/lib/site-check/rules/cookies/registry";
import { consentHars } from "@/lib/site-check/report/evidence";
import { consentStatesOf, servicesOf } from "@/lib/site-check/report/services";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { consentStateHosts, startPageFrameHosts, startPageHosts } from "@/lib/site-check/rules/consent/shared";
import legalRules from "@/lib/site-check/rules/legal/registry";
import loginRules from "@/lib/site-check/rules/login/registry";
import { LOGIN_JUDGED_RULES } from "@/lib/site-check/rules/login/registry";
import performanceRules from "@/lib/site-check/rules/performance/registry";
import httpRules from "@/lib/site-check/rules/registry";
import shopRules from "@/lib/site-check/rules/shop/registry";
import siteElsewhere from "@/lib/site-check/rules/site-elsewhere";
import { incompleteFor, startPage } from "@/lib/site-check/scan/scan";
import { toFinding } from "@/lib/site-check/types";
import type { ShopAnswersInput } from "@/lib/site-check/shop/answers";
import { withUnknownAnswers } from "@/lib/site-check/shop/answers";
import { runShopChecks } from "@/lib/site-check/shop/run.server";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { AreaContext } from "@/lib/site-check/legal-area";
import { areaContext } from "@/lib/site-check/legal-area";
import type { BrowserTickets, Skipped } from "@/lib/site-check/skipped";
import type { SiteCheckSummary } from "@/lib/site-check/summary.server";
import { searchAndTechnicalRules, summariseScan } from "@/lib/site-check/summary.server";
import { measured, noted } from "@/lib/site-check/timeline";

/**
 * Every check of the public site check in one place: it loads the site over HTTP, runs the search, technical and legal
 * rules on the scan, the consent and cookie attribute rules on what the browser captured, the accessibility rules on the scan a browser made,
 * the page speed rules on the measurement a browser made and the shop rules on the scan and the owner's answers, and says which rules produced the results.
 * A group is added here and nowhere else: the server function and the tests call this and do not list rules themselves.
 */

/** The rules whose messages the report needs for the results `runSiteChecks` returns. */
const siteCheckRules = [
    ...httpRules,
    ...aiRules,
    ...legalRules,
    ...consentRules,
    ...cookieRules,
    ...accessibilityRules,
    ...loginRules,
    ...performanceRules,
    ...shopRules,
    siteElsewhere,
];

interface SiteChecksInput {
    /**
     * The pages the accessibility batches of this run read, joined to the sample's scan before any rule reads it (`a11y/batch-pages.ts`). The
     * probe rules then judge only the pages whose probes ran, so a probe finding on a batch page carries over.
     */
    a11yPages?: ReadonlyArray<A11yPage> | undefined;
    /** Pages read in full in all, the start page and the pinned pages included. Without it the check reads no sample of the site's page list. At most 150. */
    budget?: number | undefined;
    /**
     * The legal area the site's owner stated, the countries whose own rules are on and the EU statement of a Swiss site, as one value
     * (`AreaContext`). A rule that does not apply in the area is reported as not applicable and not run (`rules/area-decisions.ts`); an
     * area-only rule (`onlyIn`) runs only for a site whose area is in `areaRules`. Without it the site is German, as before the setting existed.
     */
    context?: AreaContext | undefined;
    /**
     * The visit under AI crawlers' names (`probe/ai-crawler-visit.server.ts`), decided by the service and honoured only for a verified check that does not follow robots.txt: `due` makes the visit now (`at`
     * is the service's own time, the day the report names), `last` is the visit the service holds, which the row shows when no visit is made now. Without either, the group shows no row of it.
     */
    crawlerVisit?: { due?: { at: number } | undefined; last?: CrawlerVisit | undefined } | undefined;
    /**
     * Ask the public DNS services for the domain's DS record (DNSSEC), which Node's resolver cannot. Only the service passes it, like `domainExpiry`; without it, as in the free check, the run
     * makes no such query and the DNSSEC rules report "not tested".
     */
    dsLookup?: true | undefined;
    /** The DNS the mail records are read from. Tests replace it; a run without it uses the system's DNS. */
    dns?: DnsClient | undefined;
    /** Looks up when a host's domain expires. Only the service passes it (`lookupDomainExpiry`); without it the run makes no lookup, as in the public check. */
    domainExpiry?: ((host: string) => Promise<DomainExpiry>) | undefined;
    /**
     * Probe the fixed paths of the exposed-files rules (`probe/exposed-files.server.ts`) and ask for the files of the group `ai` (`probe/ai-files.server.ts`, three more requests): asked for by the service for a verified domain's checks only. It never runs together with
     * `respectRobots` (the free check, which probes nothing) and runs last, after every other input of the rules is read, so a site that blocks it cannot spoil another rule.
     */
    exposedFiles?: true | undefined;
    /** The instant, in milliseconds since the epoch, by which the probe must be done. Without it the probe takes its own budget. */
    exposedFilesUntil?: number | undefined;
    fetch?: FetchOptions | undefined;

    /**
     * Asks for the status of the addresses the pages link to (`links/check.server.ts`). Only the service passes it; without it, as in the public
     * check, the run requests no address a page links to. The value is the time the check may take.
     */
    links?: LinkCheckOptions | undefined;
    /**
     * The logged-in step, when the site has a login stored (`login/from-ticket.ts`): its ticket, or the reason the service did not ask for it.
     * Without it the site has no login, and no rule about the area behind one runs.
     */
    login?: LoginStepInput | undefined;
    /** Addresses the site's owner named for the imprint or the privacy policy; they replace the page a link chooses for that kind. */
    legalPageUrls?: LegalPageOverrides | undefined;
    /** Paths the site's owner pinned, read every time besides the sample. */
    pinned?: ReadonlyArray<string> | undefined;
    /**
     * Follow the site's robots.txt on every page this run reads, the start page, the navigation, the legal and pinned pages and the shop pages included (`ScanProfile.respectRobots`).
     * Only the one-off free check asks for it; without it those pages are read whatever the file says, as in a check of a verified domain.
     */
    respectRobots?: true | undefined;
    /** Addresses to read after the section pages, in order: the pages the service has not checked, then the ones checked longest ago. */
    rotation?: ReadonlyArray<string> | undefined;
    /** The key the tickets were made with. Without a usable one no ticket counts and the browser checks are not tested. */
    secret: string | undefined;
    /** The owner's answers. A missing one counts as "not sure". */
    shop?: ShopAnswersInput | undefined;
    /** How long the shop pages may be loaded, in milliseconds, at most their usual budget. The engine server gives what is left of the check's time. */
    shopBudgetMs?: number | undefined;
    /** Why a browser step gave no ticket, when the page knows (busy, over the limit, too large, start page not loaded). Without it a missing ticket means no browser. */
    skipped?: Skipped | undefined;
    /** The tickets `captureSiteState` (one per consent state), `scanSiteAccessibility` and `measureSitePerformance` made. A step without a usable one is not tested. */
    tickets: BrowserTickets;
}

/**
 * The pages behind the login this check judged, for the rules whose findings settle by them: only after a login that succeeded, and only the
 * pages that were read. A login that failed, was skipped or was never made judges none, so what was found behind it earlier stays as it was.
 */
const judgedLoggedIn = (loggedIn: ReturnType<typeof loggedInScanFromTicket> & {}): Record<string, string[]> => {
    const pages =
        loggedIn.outcome === "ok" && loggedIn.skipped === undefined
            ? loggedIn.pages.filter((entry) => entry.page.state === "scanned").map((entry) => entry.page.url)
            : [];

    return Object.fromEntries(LOGIN_JUDGED_RULES.map((ruleId) => [ruleId, pages]));
};

/** The pages the accessibility scan really scanned (`ReportedInventory.a11yScanned`); missing when the scan did not run. */
const scannedAddresses = (scan: AccessibilityScan): string[] | undefined =>
    scan.notRun === undefined ? scan.pages.filter((page) => page.state === "scanned").map((page) => page.url) : undefined;

/** The scan the accessibility rules read: the browser step's scan with the overlay widgets read from the pages and the start page's hosts, which no browser step supplies. */
const withOverlays = (scan: AccessibilityScan, { gap, overlays }: OverlaysSeen): AccessibilityScan => {
    return { ...scan, overlays, ...(gap !== undefined && { overlaysGap: gap }) };
};

const runSiteChecks = async (
    origin: string,
    {
        a11yPages,
        budget,
        context = areaContext(),
        crawlerVisit,
        dns,
        domainExpiry,
        dsLookup,
        exposedFiles,
        exposedFilesUntil,
        fetch,
        legalPageUrls,
        links,
        login,
        pinned,
        respectRobots,
        rotation,
        secret,
        shop,
        shopBudgetMs,
        skipped,
        tickets,
    }: SiteChecksInput,
): Promise<SiteCheckSummary> => {
    // The lookups run beside the page loads, so they add no time; they never throw, so a failed one cannot fail the run.
    const host = new URL(origin).hostname;
    const mailLookup = measured("dns", async () => lookupMailRecords(host, dns));
    const [loaded, expiry, mailRecords, domainRecords] = await Promise.all([
        measured("http-scan", async () =>
            scanSite(origin, fetch, {
                ...FULL_SCAN,
                ...(legalPageUrls !== undefined && { legalPageUrls }),
                ...(pinned !== undefined && { pinned }),
                ...(respectRobots === true && { respectRobots }),
                ...(budget !== undefined && { sample: { budget, rotation } }),
            }),
        ),
        domainExpiry === undefined ? undefined : measured("domain-expiry", async () => domainExpiry(new URL(origin).hostname)),
        mailLookup,
        // The records of mail transport are asked only of a domain that has mail exchangers, so the mail lookup comes first (it runs beside the page loads, so this adds no time).
        measured("dns-records", async () => {
            const mail = await mailLookup;

            return lookupDomainRecords(host, dns, undefined, undefined, {
                dsLookup: dsLookup === true,
                mailTransport: mail !== undefined && hasMailExchanger(mail.mx),
            });
        }),
    ]);
    // An address that leads to another website (the sign-in page of an access service, a moved domain) is not this site: nothing of it was read, no rule judges it, and the one result says so.
    if (incompleteFor(loaded, ["start"]).some((entry) => entry.reason === "other-site")) {
        return summariseScan(
            loaded,
            siteElsewhere.evaluate(loaded).map((result) => toFinding(siteElsewhere, result)),
        );
    }

    // A start page the site's robots.txt closes after the gate saw it answer (it redirected into a closed path) is no page the check read: the rules judge nothing, and the answer is the refusal of a closed site.
    if (loaded.robotsBlocked !== undefined) {
        return { ...summariseScan(loaded, []), robotsBlocked: loaded.robotsBlocked };
    }

    // The link check needs the pages, so it follows the page loads; it has its own fetcher and deadline and never throws.
    const linkCheck =
        links === undefined ? undefined : await measured("links", async () => checkLinks(loaded, { ...links, fetch: { ...fetch, ...links.fetch } }));
    const loadedScan = {
        ...loaded,
        ...(expiry !== undefined && { domainExpiry: expiry }),
        ...(domainRecords !== undefined && { domainRecords }),
        ...(linkCheck !== undefined && { linkCheck }),
        ...(mailRecords !== undefined && { mailRecords }),
    };
    const landedUrl = startPage(loadedScan)?.finalUrl ?? origin;
    const capture = consentCaptureFromTickets(secret, origin, tickets, landedUrl, skipped);
    // What the browser saw load over HTTP is read like the lookups: from a step that ran beside the page loads, for the start page only.
    const browserMixedContent = browserMixedContentOf(capture, startPage(loadedScan)?.finalUrl);
    const browserLibraries = browserLibrariesOf(capture, startPage(loadedScan)?.finalUrl);
    const scan = {
        ...loadedScan,
        ...(browserLibraries !== undefined && { browserLibraries }),
        ...(browserMixedContent !== undefined && { browserMixedContent }),
    };
    const sampleScan = accessibilityScanFromTicket(secret, origin, tickets, landedUrl, skipped);
    const accessibilityScan = a11yPages === undefined ? sampleScan : withBatchPages(sampleScan, a11yPages);
    const performanceScan = performanceScanFromTicket(secret, origin, tickets, landedUrl, skipped);
    const loggedIn = loggedInScanFromTicket(secret, origin, login, landedUrl);
    const shopAnswers = withUnknownAnswers(shop);
    const shopFindings = await measured("shop", async () =>
        runShopChecks(scan, shopAnswers, {
            ...(shopBudgetMs !== undefined && { budgetMs: shopBudgetMs }),
            context,
            ...(loggedIn !== undefined && { login: loggedIn }),
            policy: fetch?.policy,
            resolve: fetch?.resolve,
            ...(respectRobots === true && { isPathAllowed: allowsOfScan(loaded.robots) }),
            transport: fetch?.transport,
        }),
    );

    // The probe runs last: everything the other rules read is in the scan by now. A check that follows robots.txt (the free check) never asks for it, whatever the request says.
    const isVerified = exposedFiles === true && respectRobots !== true;
    const windowStartedAt = Date.now();
    const exposed = isVerified ? await measured("exposed-files", async () => probeScan(scan, { fetch, until: exposedFilesUntil })) : undefined;
    const scriptScan = isVerified
        ? await measured("script-secrets", async () =>
              probeScriptScan(scan, { fetch, ...(exposedFilesUntil === undefined ? {} : { budgetMs: exposedFilesUntil - Date.now() }) }),
          )
        : undefined;
    const technicalScan = {
        ...scan,
        ...(exposed === undefined ? {} : { exposedFiles: exposed }),
        ...(scriptScan === undefined ? {} : { scriptScan }),
    };
    // The files for AI assistants are asked after the exposed files, in the same window of time and under the same condition (a verified domain, never a check that follows robots.txt): the free check sends
    // none of these requests and shows no row of the group `ai`, neither a finding nor "not tested".
    const aiFiles = isVerified
        ? await measured("ai-files", async () =>
              probeAiScan(scan, {
                  fetch,
                  isShop: shopSiteOf(scan).detection.isShop || shopAnswers.concludesOnline === "yes",
                  until: exposedFilesUntil,
                  windowEndsAt: windowStartedAt + PROBES_BUDGET_MS,
              }),
          )
        : undefined;
    // The visit under the crawlers' names is the last request of the check, in what is left of the same window, and only when the service says it is due.
    const visited =
        isVerified && aiFiles !== undefined && crawlerVisit?.due !== undefined
            ? await measured("ai-crawler-visit", async () =>
                  visitCrawlers(scan, { fetch, until: Math.min(exposedFilesUntil ?? Number.POSITIVE_INFINITY, windowStartedAt + PROBES_BUDGET_MS) }),
              )
            : undefined;
    // Said in the check's timeline (not in the report): a visit that was due and not made, and why.
    if (visited !== undefined && "reason" in visited) {
        noted("ai-crawler-visit", { notMade: visited.reason });
    }

    const madeVisit: CrawlerVisit | undefined =
        visited !== undefined && "outcomes" in visited && crawlerVisit?.due !== undefined ? { at: crawlerVisit.due.at, outcomes: visited.outcomes } : undefined;
    const shownVisit = madeVisit ?? (isVerified ? crawlerVisit?.last : undefined);
    const aiScan =
        aiFiles === undefined
            ? undefined
            : {
                  ...scan,
                  aiFiles,
                  browserText: browserTextOf(capture, startPage(loadedScan)?.finalUrl),
                  ...(shownVisit !== undefined && { crawlerVisit: shownVisit }),
              };

    const startHosts = startPageHosts(capture);
    const hostsReason = capture.states.none.status === "not-tested" ? capture.states.none.reason : undefined;
    const legalInput = { area: context.area, hosts: startHosts, hostsReason, http: scan };
    const summary = summariseScan(
        scan,
        [
            ...runRules(searchAndTechnicalRules, technicalScan, context),
            ...(aiScan === undefined ? [] : runRules(aiRules, aiScan, context)),
            ...runRules(legalRules, legalInput, context),
            ...runRules(consentRules, capture, context),
            ...runRules(cookieRules, capture, context),
            ...runRules(
                accessibilityRules,
                withOverlays(
                    accessibilityScan,
                    overlaysOf(
                        scan,
                        startHosts === undefined ? undefined : [...startHosts, ...startPageFrameHosts(capture)],
                        capture.states.none.status === "not-tested" ? capture.states.none.reason : undefined,
                    ),
                ),
                context,
            ),
            ...(loggedIn === undefined ? [] : runRules(loginRules, loggedIn, context)),
            ...runRules(performanceRules, performanceScan, context),
            ...shopFindings,
        ],
        {
            a11yScanned: scannedAddresses(accessibilityScan),
            ruleJudged: { ...judgedByRule(accessibilityScan), ...(loggedIn === undefined ? {} : judgedLoggedIn(loggedIn)) },
        },
    );

    const hars = consentHars(capture);

    // What the browser measured on the start page, as an overview for the report; a run without a browser step says it was not measured.
    const consentStates = consentStatesOf(consentStateHosts(capture));
    const policyServices = policyServicesOf(legalInput);
    const ownerLegalPages = readOwnerLegalPages(scan);

    return {
        ...summary,
        ...(hars.length > 0 && { evidence: { hars } }),
        ...(consentStates.some((entry) => entry.before.measured || entry.after.measured) && { consentStates }),
        ...(madeVisit !== undefined && { crawlerVisit: madeVisit }),
        ...(ownerLegalPages !== undefined && { ownerLegalPages }),
        ...(policyServices !== undefined && { policyServices }),
        services: servicesOf(startHosts, startPageFrameHosts(capture)),
    };
};

export type { SiteChecksInput };
export { judgedLoggedIn, runSiteChecks, siteCheckRules };
