/**
 * The check engine over HTTP, for the service on a developer's machine: `GET /health`, `POST /check`, `POST /accessibility` (the browser accessibility scan of
 * a batch of addresses, and nothing else of a check: the service hands its pages back in `a11yPages` of the check) and `POST /deliver` (one alert to a
 * customer's webhook, through the guarded connection: `engine-deliver.ts`). The service reaches it at `ENGINE_URL` (`apps/service/lunora/lib/engine.ts`); in production a container runs the same functions.
 *
 * No transport override: the engine's own guard refuses private and local addresses here as everywhere else. The one resolver option (`resolve`) is for the front door's check of the start address's name; a test injects it, the program never does.
 *
 * `POST /login-test` logs in alone with a test account's details and answers a fixed code (the "Login testen" button). A request that carries a
 * password is answered only when signed: an engine without a secret refuses it. For a verified site the request may carry the site's check header (`check-header.ts`), which the login's
 * browser page then sends to the site's own https addresses only, as the batches do. The browser checks run here too: the four consent states, the accessibility scan and the page speed measurement, in the browser installed on this
 * machine (`browser-source.ts` launches it outside a production build). Their results are sealed with a secret that lives
 * only in this process and handed to the checks, so a local report has consent, accessibility and page speed results. With
 * `ENGINE_BROWSER=0` those groups are "not tested", as on any check without a browser. Started as a program, the engine first checks its install
 * (`self-check.ts`) and does not listen when a browser or the consent data is missing, unless `ENGINE_BROWSER=0` or `ENGINE_SELF_CHECK=0` says so.
 */
import { randomBytes } from "node:crypto";
import type { EventEmitter } from "node:events";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

import type { ResolveAddresses } from "@/lib/public-url/guard";
import { judgeHost } from "@/lib/public-url/guard";
import { checkUrl, withScheme } from "@/lib/public-url/url";
import type { A11yShotRef } from "@/lib/site-check/a11y/collect-shots";
import { collectShots } from "@/lib/site-check/a11y/collect-shots";
import { scanBatch } from "@/lib/site-check/a11y/scan-site.server";
import { withoutPageShots } from "@/lib/site-check/a11y/ticket";
import type { A11yPage } from "@/lib/site-check/a11y/types";
import { isPinningAsked, reportPinRefused, setPinnedProxyProvider } from "@/lib/site-check/capture/pinning";
import { MIN_STATE_MS, STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import type { PageFacts } from "@/lib/site-check/discover/page-facts";
import { crawlerVisitInputOf } from "@/lib/site-check/probe/ai-crawler-visit";
import { robotsGate } from "@/lib/site-check/discover/robots-gate.server";
import type { LegalPageOverrides } from "@/lib/site-check/http-types";
import { isLegalPageAddress, LEGAL_OVERRIDE_KINDS } from "@/lib/site-check/legal/pages";
import type { AreaContext, CountryArea } from "@/lib/site-check/legal-area";
import { areaContext, COUNTRY_AREAS, isCountryArea, isLegalArea } from "@/lib/site-check/legal-area";
import { effectiveArea } from "@/lib/site-check/rules/area-decisions";
import { lookupDomainExpiry } from "@/lib/site-check/domain/expiry.server";
import type { FetchOptions } from "@/lib/site-check/fetch.server";
import { FETCH_LIMITS } from "@/lib/site-check/fetch.server";
import type { CrawlerVisit, KnownLink, LinkProblem, LinkReport, LinkRotation, ReportedInventory, RobotsBlock } from "@/lib/site-check/http-types";
import type { LoginStepInput } from "@/lib/site-check/login/from-ticket";
import { scanLoggedIn } from "@/lib/site-check/login/logged-in.server";
import type { LoginCredentials, LoginOutcome, LoginSkip } from "@/lib/site-check/login/types";
import { MAX_LOGIN_PAGES } from "@/lib/site-check/login/types";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { runSiteChecks, siteCheckRules } from "@/lib/site-check/run.server";
import { isRecord } from "@/lib/site-check/guards";
import { hostWithoutWww } from "@/lib/site-check/scan/scan";
import { PROBES_BUDGET_MS } from "@/lib/site-check/probe/ai-files.server";
import { SHOP_BUDGET_MS } from "@/lib/site-check/shop/run.server";
import type { BrowserTickets, Skipped } from "@/lib/site-check/skipped";
import { createTimeline, measured, noted, withTimeline } from "@/lib/site-check/timeline";
import type { CheckHeaderSecret } from "@/lib/site-check/check-header";
import { checkHeaderOf, grantFor, withCheckHeader } from "@/lib/site-check/check-header";
import { scrubScan, scrubString } from "@/lib/site-check/login/scrub";
import type { LoginInput } from "@/server/browser-steps";
import { browserSteps, settle } from "@/server/browser-steps";
import type { PinnedProxyPool, PinnedProxyPoolOptions } from "@/server/pinned-proxy";
import { createPinnedProxyPool } from "@/server/pinned-proxy";
import { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, LINK_MIN_MS, MIN_SCAN_MS, REPORT_RESERVE_MS } from "@/server/check-limits";
import {
    engineSecrets,
    isSignedLength,
    isSignedRequest,
    LENGTH_HEADER,
    LENGTH_SIGNATURE_HEADER,
    lengthOf,
    SIGNATURE_HEADER,
    signatureOf,
    startupRefusal,
    TIMESTAMP_HEADER,
} from "@/server/engine-auth";
import type { BatchScan } from "@/server/engine-accessibility";
import { batchPagesOf, isAddress, isOnSiteOf, MAX_ADDRESS_LENGTH, parseBatchInput, screenshotsOf, tabsOf } from "@/server/engine-accessibility";
import type { CheckDiagnostics, CheckLimits } from "@/server/engine-diagnostics";
import { batchDiagnosticsOf, buildCheckDiagnostics, checkLogLineOf } from "@/server/engine-diagnostics";
import type { EvidenceFile } from "@/lib/site-check/report/evidence";
import { evidenceFiles } from "@/lib/site-check/report/evidence";
import type { DeliverInput, DeliverResult } from "@/server/engine-deliver";
import { deliver, parseDeliverInput } from "@/server/engine-deliver";
import { selfCheckFailures } from "@/server/self-check";

/**
 * A request body is a URL, a locale, at most a plan's worth of short paths, at most 150 addresses to rotate through and the links
 * the service knows (at most `MAX_LINK_ROWS` of them, each with a few short page addresses), which together stay far below this;
 * anything larger is not one.
 */
const MAX_BODY_BYTES = 3 * 1024 * 1024;
/**
 * What a check may be, at most, when its length is declared and signed (`x-engine-body-length`): it may carry the pages of the batches of its run
 * (`a11yPages`, at most 500), and a page that has findings weighs about 10 to 30 kB as JSON, so the 500 of a large site need more than the limit
 * above. Only `/check` takes it. The engine refuses a declared length over it with a 413 before it reads a byte.
 */
const MAX_CHECK_BODY_BYTES = 16 * 1024 * 1024;
/**
 * What `/accessibility` takes: at most 60 addresses of at most 1024 characters, a few hundred kilobytes even with every character escaped. Every
 * route has such a cap, which a signed declared length is held to; a request behind a secret without a declared length is refused before its body is read.
 */
const MAX_BATCH_BODY_BYTES = 512 * 1024;
/** What `/deliver` (at most 128 K characters of body, six bytes each when escaped) and `/login-test` (an address and a few credentials) take. */
const MAX_SMALL_BODY_BYTES = 1024 * 1024;
const MAX_PINNED = 20;
const MAX_PATH_LENGTH = 2048;
/** The links the service sends: the window to ask, and the known addresses (the window and the broken ones), each with a few of the pages that link to it. */
const MAX_LINK_WINDOW = 300;
const MAX_LINK_ROWS = 800;
const MAX_LINK_PAGES = 3;
const MAX_LINK_PAGE_LENGTH = 512;

interface CheckInput {
    /**
     * The secret header of a verified site (`check-header.ts`): sent to that site's own https addresses (the host and its `www.` twin) by the page loads and the browser steps, and to no other host,
     * redirects included. Kept only for a check that is verified (`isVerifiedCheck`); the free check never carries it. It never leaves the engine: not in the report, the timeline, a log line or an error.
     */
    checkHeader?: CheckHeaderSecret | undefined;
    /**
     * The pages the accessibility batches of this run read (`POST /accessibility`), at most 500, as that route answered them. They are joined to
     * the scan of the sample before any rule reads it, never judged alone. Without it the check judges the sample's pages only.
     */
    a11yPages?: A11yPage[] | undefined;
    /**
     * What decides which rules run (`AreaContext`), built once from the request's `area`, `areaRules` and `euTarget`. A request that sends none of them is
     * a German site with no country rules, as it always was. A rule that does not apply in the area is reported as not applicable and not run; a rule of a
     * country (`onlyIn`) runs only for a site whose `area` is that country and is in `areaRules`; the report names both (`legalArea`, `areaRules`). The EU
     * statement is sent only as `true`, and only with the area `ch`; the rules of the GDPR then run for it too (`ruleRunsIn`), when the Swiss rules are on.
     */
    context: AreaContext;
    /**
     * Probe the fixed paths of the exposed-files rules (`probe/exposed-files.server.ts`): the service asks for it for a verified domain's checks only, as it does for `screenshots`. It is
     * read only as `true`, and ignored together with `respectRobots` (the free check probes nothing). The probe runs last in the check and reads at most 12 paths.
     */
    exposedFiles?: true | undefined;
    /**
     * The visit under AI crawlers' names (`probe/ai-crawler-visit.server.ts`), decided by the service: `due` asks for it now, `last` is the one the service holds. Kept only for a verified check
     * (`isVerifiedCheck`), read defensively (`crawlerVisitInputOf`) and dropped when it is not of this shape; an engine from before it ignores the field and makes no visit.
     */
    crawlerVisit?: { due?: { at: number }; last?: CrawlerVisit } | undefined;
    /** Pages read from the site's page list besides the start page, the navigation and the legal and pinned pages, 1 to 150 (a check reads at most 150 in all). Without it the check reads no sample of the site's page list. */
    budget?: number | undefined;
    /** The links the service knows of: the window to ask first, and what it holds of each address. Without it the check asks only for the links of the pages. */
    links?: LinkRotation | undefined;
    locale: "de" | "en";
    /** The site's stored login. It holds the password: it is used by the logged-in step and nowhere else, and is never written into a result. */
    login?: LoginInput | undefined;
    pinned: string[];
    /**
     * Follow the site's robots.txt on every page, the start page included: the one-off free check sends it (`checkWith`). The engine reads robots.txt before any page and any
     * browser step, answers `robotsBlocked` for a site that closes its start page to the check or whose file it cannot read, and reads no page the file closes. Without it
     * (a verified site's check) the start page, the navigation, the legal and the pinned pages are read whatever the file says. The whole body is signed, so the service's
     * choice cannot be changed on the way.
     */
    respectRobots?: true | undefined;
    /** Addresses the site's owner named for the imprint or the privacy policy (a path or a URL on the site); they replace the page a link chooses for that kind. Dropped when not on the site. */
    legalPageUrls?: LegalPageOverrides | undefined;
    /** Addresses to read after the section pages, in order, at most 150. */
    rotation: string[];
    /**
     * Take a picture of the first element of each violated accessibility rule of the sample's pages (`a11y/shots.server.ts`): at most 30, each at most
     * 150 KB, never on a page of the login step. They come back in `shots` of the answer, never in the report. Off unless the service asks, and the service asks
     * for a verified site's own checks only: the free one-off check never does.
     */
    screenshots?: true | undefined;
    /**
     * Take one JPEG screenshot of each settled consent state (none, reject, accept, gpc) for the run's evidence package (`capture/capture-state.ts`). Separate from
     * `screenshots`, which asks for pictures of accessibility findings. Only a verified site's own check asks for it, never the free one-off check.
     */
    evidence?: true | undefined;
    /** How many pages the accessibility scan reads side by side, 1 to 3. Without it, one at a time. */
    tabs?: number | undefined;
    url: string;
}

/**
 * True for the check of a verified domain: the service asks for the probe of fixed paths for it only (`exposedFiles`), and the one-off free check follows robots.txt (`respectRobots`), which always
 * wins. The probe and the check header run under this one condition, by design: the service sends the flag and the header for verified runs only, and the signature of the request is what says so.
 */
const isVerifiedCheck = (input: Pick<CheckInput, "exposedFiles" | "respectRobots">): boolean => input.exposedFiles === true && input.respectRobots !== true;

/** What a check returns: the report, and the site's page list with the pages this check read, which is not part of the report. */
interface CheckResult {
    /** The visit under AI crawlers' names this check made: the outcome for each crawler. Missing when no request of it was sent; the service keeps it with its own time. */
    crawlerVisit?: CrawlerVisit | undefined;
    /** Where the check's time went (`engine-diagnostics.ts`): next to the report in the answer, never part of it. The service does not read it. */
    diagnostics?: CheckDiagnostics | undefined;
    /** The host name the start address leads to when that is another website: the report then holds the one result that says so, and the service stores it as the answer. */
    elsewhere?: string | undefined;
    inventory?: ReportedInventory | undefined;
    /** What the link check asked and found, for the service's link list. */
    links?: LinkReport | undefined;
    /** What the login came to, when one was made: a fixed code. The service keeps it as the login's last result. */
    login?: { outcome: LoginOutcome; timedOut?: true } | undefined;
    /** What the pages that were read say of themselves, for the service's change alerts. */
    pageFacts?: PageFacts | undefined;
    report: unknown;
    /** True when the check honoured `respectRobots`: the service reads a free check's answer without it as an engine that did not know the flag, and does not use it. */
    robotsApplied?: true | undefined;
    /**
     * Set when the check follows robots.txt and the site's file closes its start page to the check (`disallowed`) or cannot be read (`unreadable`): there is no report. Usually
     * no page was read and no browser opened (the gate); when the start page redirected into a closed path only after the gate saw it answer, the browser steps may already have
     * loaded the address it first answered at. The answer says so with this and nothing else: it is not `startLoaded: false`, which means the site did not answer.
     */
    robotsBlocked?: RobotsBlock | undefined;
    /** Evidence artifacts (redacted HAR per consent state and state screenshots) for the service to store beside the report. Not part of the report. */
    evidence?: EvidenceFile[] | undefined;
    /** The pictures the accessibility scan took (`screenshots` of the request), by page and selector; none when it took none. Not part of the report. */
    shots?: A11yShotRef[] | undefined;
    startLoaded: boolean;
}

/** Runs one check and returns the JSON report. Injected so the tests do not reach the network. */
type Check = (origin: string, input: CheckInput) => Promise<CheckResult>;

/**
 * What the steps after the browser may take, from what is left of the check's time when they start. The page loads and the shop pages
 * take their usual budget, or the same share of what is left when the browser steps took more than they should (in proportion to the
 * time the reserve keeps for each, the link check's least included), and the link check ends in time for the shop pages and the report. A check that probes
 * the fixed paths (`probeMs`, the budget the exposed-files probe and the probe of the files for AI share) keeps that time back from the end first: the probe runs after the shop pages and must not find its time used up.
 */
const budgetsAfterBrowser = (startedAt: number, now: number, probeMs = 0): { linkUntil: number; scanMs: number; shopMs: number } => {
    const end = startedAt + CHECK_LIMIT_MS - REPORT_RESERVE_MS - probeMs;
    const remaining = Math.max(0, end - now);
    const parts = FETCH_LIMITS.deadlineMs + LINK_MIN_MS + SHOP_BUDGET_MS;
    const shopMs = Math.min(SHOP_BUDGET_MS, Math.floor((remaining * SHOP_BUDGET_MS) / parts));

    return {
        linkUntil: end - shopMs,
        scanMs: Math.min(FETCH_LIMITS.deadlineMs, Math.floor((remaining * FETCH_LIMITS.deadlineMs) / parts)),
        shopMs,
    };
};

/** The constants above, as the answer's diagnostics echo them. */
const LIMITS: CheckLimits = { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, MIN_STATE_MS, STATE_BUDGET_MS };

/** Seals the browser results between the steps and the checks; it never leaves this process. */
const TICKET_SECRET = randomBytes(32).toString("hex");

/**
 * The link check of a request: only a request that carries the links the service knows runs it, which is every run of the service and
 * no other request (the one-time free check reaches this server without them), and it takes the time that is left until `until`.
 */
const linkOptionsOf = (input: CheckInput, until: number): { rotation: LinkRotation; until: number } | undefined =>
    input.links === undefined ? undefined : { rotation: input.links, until };

/** Everything after the browser steps: the page loads, the link check, the shop pages and the report, within what is left of the check's time. */
const afterBrowserSteps = async (
    origin: string,
    input: CheckInput,
    startedAt: number,
    browser: {
        login?: LoginStepInput | undefined;
        loginOutcome?: LoginOutcome | undefined;
        loginTimedOut?: true | undefined;
        shots?: A11yShotRef[] | undefined;
        skipped: Skipped;
        stateShots?: { base64: string; state: "accept" | "gpc" | "none" | "reject" }[] | undefined;
        tickets: BrowserTickets;
    },
    fetch?: FetchOptions,
): Promise<CheckResult> => {
    const { login, loginOutcome, loginTimedOut, shots, skipped, stateShots, tickets } = browser;
    const now = Date.now();
    // The probe asks for paths no link names: only a request that says its domain is verified, and never one that follows robots.txt.
    const isProbing = isVerifiedCheck(input);
    const budgets = budgetsAfterBrowser(startedAt, now, isProbing ? PROBES_BUDGET_MS : 0);

    noted("budgets", { linkMs: Math.max(0, budgets.linkUntil - now), scanMs: budgets.scanMs, shopMs: budgets.shopMs });

    const result = await runSiteChecks(origin, {
        a11yPages: input.a11yPages,
        budget: input.budget,
        context: input.context,
        ...(isProbing && input.crawlerVisit !== undefined && { crawlerVisit: input.crawlerVisit }),
        // Only a service run asks a registry for the domain and a public DNS service for its DS record; the one-time free check, which carries no links, asks neither.
        domainExpiry: input.links === undefined ? undefined : lookupDomainExpiry,
        ...(input.links !== undefined && { dsLookup: true as const }),
        fetch: { ...fetch, deadlineMs: budgets.scanMs },
        ...(input.legalPageUrls !== undefined && { legalPageUrls: input.legalPageUrls }),
        links: linkOptionsOf(input, budgets.linkUntil),
        login,
        pinned: input.pinned,
        ...(isProbing && { exposedFiles: true as const, exposedFilesUntil: startedAt + CHECK_LIMIT_MS - REPORT_RESERVE_MS }),
        ...(input.respectRobots === true && { respectRobots: true as const }),
        rotation: input.rotation,
        secret: TICKET_SECRET,
        shopBudgetMs: budgets.shopMs,
        skipped,
        tickets,
    });
    // The start page redirected, after the gate saw it answer, into a path the site's robots.txt closes: the same refusal as a closed start page, not a site that did not answer. The browser steps ran before this, on the address that first answered.
    if (result.robotsBlocked !== undefined) {
        return { report: undefined, robotsApplied: true, robotsBlocked: result.robotsBlocked, startLoaded: false };
    }

    const report = await measured("report-build", () =>
        toJsonReport(
            buildReport([...result.findings, ...result.notTested], {
                area: effectiveArea(input.context),
                ...(result.consentStates !== undefined && { consentStates: result.consentStates }),
                locale: input.locale,
                ...(result.ownerLegalPages !== undefined && { ownerLegalPages: result.ownerLegalPages }),
                ...(result.policyServices !== undefined && { policyServices: result.policyServices }),
                pages: result.pages,
                pagesChecked: result.pagesChecked,
                rules: siteCheckRules,
                scannedOn: new Date().toISOString().slice(0, 10),
                services: result.services,
                site: result.site || hostWithoutWww(new URL(origin).hostname),
            }),
        ),
    );

    const evidence = evidenceFiles(result.evidence?.hars ?? [], stateShots ?? []);

    return {
        ...(evidence.length > 0 && { evidence }),
        ...(result.crawlerVisit !== undefined && { crawlerVisit: result.crawlerVisit }),
        ...(result.elsewhere !== undefined && { elsewhere: result.elsewhere }),
        inventory: result.inventory,
        links: result.links,
        ...(loginOutcome !== undefined && { login: { outcome: loginOutcome, ...(loginTimedOut !== undefined && { timedOut: loginTimedOut }) } }),
        pageFacts: result.pageFacts,
        report,
        ...(shots !== undefined && shots.length > 0 && { shots }),
        startLoaded: result.startLoaded,
    };
};

/**
 * The check with the network seams of its page loads (`fetch`: the transport and the resolver, which a test replaces). A request that carries `respectRobots` asks the
 * robots gate first, before any browser opens and before the start page is read: a site whose robots.txt closes its start page, or cannot be read, is answered as blocked,
 * and the browser steps and every page load that follow read only what the file of the host the start page landed on allows.
 */
const checkWith =
    (fetch?: FetchOptions): Check =>
    async (origin, input) => {
        const timeline = createTimeline();

        // One ledger for the whole check: a site that asked to be left alone is not asked again by any step of it. The check header goes to the verified site only, and a free check has none.
        const grant = input.checkHeader !== undefined && isVerifiedCheck(input) ? grantFor(input.checkHeader, origin) : undefined;

        return withHostLedger(async () =>
            withCheckHeader(grant, async () =>
                withTimeline(timeline, async () => {
                    const startedAt = Date.now();
                    const gate = input.respectRobots === true ? await measured("robots-gate", async () => robotsGate(origin, fetch)) : undefined;

                    if (gate?.kind === "blocked") {
                        return { report: undefined, robotsApplied: true as const, robotsBlocked: gate.reason, startLoaded: false };
                    }

                    // A site that is not there did not answer: that is `site_unreachable` for the service, as for any check, and no browser opens for it.
                    if (gate?.kind === "unreachable") {
                        return { report: undefined, robotsApplied: true as const, startLoaded: false };
                    }

                    const browser = await measured("browser-steps", async () =>
                        browserSteps(origin, gate === undefined ? input : { ...input, isPathAllowed: gate.isPathAllowed }, { secret: TICKET_SECRET }),
                    );
                    const result = await measured("after-browser", async () => afterBrowserSteps(origin, input, startedAt, browser, fetch));

                    if (result.robotsBlocked !== undefined) {
                        return result;
                    }

                    return {
                        ...result,
                        diagnostics: buildCheckDiagnostics(timeline.read(), LIMITS, result.report),
                        ...(gate !== undefined && { robotsApplied: true as const }),
                    };
                }),
            ),
        );
    };

const defaultCheck: Check = checkWith();

/** Writes the log line of a finished check or batch. Logging never changes the answer: a line that cannot be made or written is dropped. */
const writeLog = (
    log: (line: string) => void,
    route: "accessibility" | "check",
    origin: string,
    ms: number,
    diagnostics: Parameters<typeof checkLogLineOf>[3],
    outcome?: string,
): void => {
    try {
        log(checkLogLineOf(route, origin, ms, diagnostics, outcome));
    } catch {
        // Dropped on purpose.
    }
};

const send = (response: ServerResponse, status: number, body: unknown): void => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
};

/**
 * How much of the value standing at the end or the start of a string counts as the value cut in the middle: a long random value is found by a few characters in ordinary words (the login's
 * four would mask a site's own text for nothing), twelve are not.
 */
const CHECK_HEADER_CUT_CHARS = 12;

/**
 * What the engine answers, with the value of the check header masked wherever a page of the site gave it back to the check (a page that echoes its request headers would otherwise put
 * it into an excerpt, and a report is shown to people the owner did not give it to). The same walk as the stored login's password (`scrubScan`), with a longer cut: a string that carries the value
 * is masked, and one that still does throws, so the engine answers 500 (a name only) and never leaks. A picture is not searched, only named: a page that gave the value back shows it, and so
 * could a picture of it, so when the value was found anywhere in the answer no picture is kept.
 */
const withoutCheckHeader = <T extends Record<string, unknown> & { shots?: A11yShotRef[] | undefined }>(answer: T, secret: CheckHeaderSecret | undefined): T => {
    if (secret === undefined) {
        return answer;
    }

    const secrets = [secret.reveal()];
    const options = { minCutChars: CHECK_HEADER_CUT_CHARS };
    const { shots, ...rest } = answer;
    const scrubbed = scrubScan(rest, secrets, options);
    const isEchoed = JSON.stringify(scrubbed) !== JSON.stringify(rest);

    if (shots === undefined || isEchoed) {
        return scrubbed as T;
    }

    return {
        ...scrubbed,
        shots: shots.map((shot) => ({ ...shot, page: scrubString(shot.page, secrets, options), selector: scrubString(shot.selector, secrets, options) })),
    } as T;
};

const headerOf = (request: IncomingMessage, name: string): string | undefined => {
    const value = request.headers[name];

    return typeof value === "string" ? value : undefined;
};

/** The body's bytes, or undefined when it is over `limit`. */
const readBody = async (request: IncomingMessage, limit: number): Promise<Buffer | undefined> => {
    const chunks: Buffer[] = [];
    let size = 0;

    for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;

        if (size > limit) {
            return undefined;
        }

        chunks.push(chunk);
    }

    return Buffer.concat(chunks);
};

/** The bytes as JSON, or undefined when they are not JSON. */
const parseJson = (body: Buffer): unknown => {
    try {
        return JSON.parse(body.toString("utf8")) as unknown;
    } catch {
        return undefined;
    }
};

const LINK_PROBLEMS: ReadonlyArray<LinkProblem> = ["dns", "loop", "refused", "reset", "status", "timeout", "tls"];

const isProblem = (value: string): value is LinkProblem => (LINK_PROBLEMS as ReadonlyArray<string>).includes(value);

/** One known link, or undefined when it does not have its shape: an address, at most a few page addresses and, when broken, why. */
const knownLinkOf = (value: unknown): KnownLink | undefined => {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }

    const { broken, pages, url } = value as { broken?: unknown; pages?: unknown; url?: unknown };

    if (
        !isAddress(url) ||
        !Array.isArray(pages) ||
        pages.length > MAX_LINK_PAGES ||
        !pages.every((page): page is string => typeof page === "string" && page.length <= MAX_LINK_PAGE_LENGTH)
    ) {
        return undefined;
    }

    if (broken === undefined) {
        return { pages, url };
    }

    const { problem, status } = (typeof broken === "object" && broken !== null ? broken : {}) as { problem?: unknown; status?: unknown };

    if (typeof problem !== "string" || !isProblem(problem) || (status !== undefined && (typeof status !== "number" || !Number.isSafeInteger(status)))) {
        return undefined;
    }

    return { broken: { problem, ...(status !== undefined && { status }) }, pages, url };
};

/** The links the service sends: `undefined` when none are sent, `"invalid"` when they do not have their shape. */
// eslint-disable-next-line sonarjs/function-return-type -- three answers on purpose: none sent, not its shape, or the links
const linksOf = (value: unknown): LinkRotation | "invalid" | undefined => {
    if (value === undefined) {
        return undefined;
    }

    const { isKnownCut, known, window } = (typeof value === "object" && value !== null ? value : {}) as {
        isKnownCut?: unknown;
        known?: unknown;
        window?: unknown;
    };

    if (typeof isKnownCut !== "boolean" || !Array.isArray(known) || known.length > MAX_LINK_ROWS || !Array.isArray(window) || window.length > MAX_LINK_WINDOW) {
        return "invalid";
    }

    const addresses = window.filter((url): url is string => isAddress(url));
    const rows = known.map((entry): KnownLink | undefined => knownLinkOf(entry));

    return addresses.length === window.length && rows.every((row): row is KnownLink => row !== undefined)
        ? { isKnownCut, known: rows, window: addresses }
        : "invalid";
};

const MAX_CREDENTIAL = 1000;
const MAX_SELECTOR = 1000;
const MAX_LOGIN_ADDRESS = 2048;
const LOGIN_SKIPS: ReadonlyArray<LoginSkip> = ["paused", "unreadable", "unsafe-link"];

const textOf = (value: unknown, limit: number): string | undefined =>
    typeof value === "string" && value.length > 0 && value.length <= limit ? value : undefined;

const optionalTextOf = (value: unknown, limit: number): string | undefined | "invalid" =>
    value === undefined ? undefined : (textOf(value, limit) ?? "invalid");

/**
 * The login credentials of a request, or undefined when they do not have their shape. Only the shape is checked here: that the login page and the
 * pages are on the checked site is the step's to refuse (it knows the origin, and answers `unsafe-form`). Nothing of a refused body is repeated.
 */
const credentialsOf = (value: unknown): LoginCredentials | undefined => {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }

    const { loginUrl, password, passwordSelector, submitSelector, successCheck, username, usernameSelector } = value as Record<string, unknown>;
    const check = (typeof successCheck === "object" && successCheck !== null ? successCheck : {}) as { kind?: unknown; value?: unknown };
    const selectors = [
        optionalTextOf(passwordSelector, MAX_SELECTOR),
        optionalTextOf(submitSelector, MAX_SELECTOR),
        optionalTextOf(usernameSelector, MAX_SELECTOR),
    ];
    const address = textOf(loginUrl, MAX_LOGIN_ADDRESS);
    const secret = textOf(password, MAX_CREDENTIAL);
    const name = textOf(username, MAX_CREDENTIAL);
    const checkValue = textOf(check.value, MAX_SELECTOR);

    if (
        address === undefined ||
        secret === undefined ||
        name === undefined ||
        checkValue === undefined ||
        (check.kind !== "selector" && check.kind !== "url-prefix") ||
        selectors.includes("invalid")
    ) {
        return undefined;
    }

    const [passwordSel, submitSel, usernameSel] = selectors as (string | undefined)[];

    return {
        loginUrl: address,
        password: secret,
        ...(passwordSel === undefined ? {} : { passwordSelector: passwordSel }),
        ...(submitSel === undefined ? {} : { submitSelector: submitSel }),
        successCheck: { kind: check.kind, value: checkValue },
        username: name,
        ...(usernameSel === undefined ? {} : { usernameSelector: usernameSel }),
    };
};

/** The login of a request: `undefined` when none is sent, `"invalid"` when it does not have its shape. */
// eslint-disable-next-line sonarjs/function-return-type -- three answers on purpose: none sent, not its shape, or the login
const loginOf = (value: unknown): LoginInput | "invalid" | undefined => {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "object" || value === null) {
        return "invalid";
    }

    const { credentials, paths, skipped } = value as { credentials?: unknown; paths?: unknown; skipped?: unknown };

    if (skipped !== undefined) {
        return LOGIN_SKIPS.includes(skipped as LoginSkip) ? { skipped: skipped as LoginSkip } : "invalid";
    }

    const parsed = credentialsOf(credentials);

    if (
        parsed === undefined ||
        !Array.isArray(paths) ||
        paths.length > MAX_LOGIN_PAGES ||
        !paths.every((path): path is string => typeof path === "string" && path.length <= MAX_PATH_LENGTH)
    ) {
        return "invalid";
    }

    return { credentials: parsed, paths };
};

/**
 * The countries whose own rules are on, from a request: a list of each of the areas of a country at most once, in the order of the areas, or
 * undefined for none (an empty list is none). Anything else is refused: a service that sends a list it does not mean would otherwise get a
 * check that runs fewer or more rules than it asked for.
 */
const areaRulesOf = (value: unknown): CountryArea[] | undefined | "invalid" => {
    if (value === undefined) {
        return undefined;
    }

    if (!Array.isArray(value) || !value.every((entry) => isCountryArea(entry)) || new Set(value).size !== value.length) {
        return "invalid";
    }

    const countries = COUNTRY_AREAS.filter((country) => value.includes(country));

    return countries.length === 0 ? undefined : countries;
};

/** Addresses the owner named for the imprint or the privacy policy; entries of another shape are dropped before the check. */
const legalPageUrlsOf = (value: unknown): LegalPageOverrides | undefined => {
    if (value === undefined || typeof value !== "object" || value === null || Array.isArray(value)) {
        return undefined;
    }

    const input = value as { imprint?: unknown; privacy?: unknown };
    const result: LegalPageOverrides = {};

    for (const kind of LEGAL_OVERRIDE_KINDS) {
        const raw = input[kind];

        if (typeof raw !== "string") {
            continue;
        }

        const text = raw.trim();

        if (!isLegalPageAddress(text)) {
            continue;
        }

        result[kind] = text;
    }

    return Object.keys(result).length > 0 ? result : undefined;
};

/** The check input, or undefined when the body does not have its shape. */
const parseInput = (body: unknown): CheckInput | undefined => {
    if (typeof body !== "object" || body === null) {
        return undefined;
    }

    const {
        a11yPages: sentPages,
        area: sentArea,
        areaRules: sentAreaRules,
        budget,
        checkHeader: sentCheckHeader,
        crawlerVisit: sentCrawlerVisit,
        euTarget: sentEuTarget,
        evidence: sentEvidence,
        exposedFiles: sentExposedFiles,
        legalPageUrls: sentLegalPageUrls,
        links: sentLinks,
        locale,
        login: sentLogin,
        pinned = [],
        respectRobots: sentRespectRobots,
        rotation = [],
        screenshots: sentScreenshots,
        tabs: sentTabs,
        url,
    } = body as {
        a11yPages?: unknown;
        area?: unknown;
        areaRules?: unknown;
        budget?: unknown;
        checkHeader?: unknown;
        crawlerVisit?: unknown;
        euTarget?: unknown;
        evidence?: unknown;
        exposedFiles?: unknown;
        legalPageUrls?: unknown;
        links?: unknown;
        locale?: unknown;
        login?: unknown;
        pinned?: unknown;
        respectRobots?: unknown;
        rotation?: unknown;
        screenshots?: unknown;
        tabs?: unknown;
        url?: unknown;
    };

    if (
        typeof url !== "string" ||
        !Array.isArray(pinned) ||
        pinned.length > MAX_PINNED ||
        !Array.isArray(rotation) ||
        rotation.length > FETCH_LIMITS.samplePages
    ) {
        return undefined;
    }

    if (!pinned.every((path): path is string => typeof path === "string" && path.length <= MAX_PATH_LENGTH)) {
        return undefined;
    }

    if (!rotation.every((address): address is string => typeof address === "string" && address.length <= MAX_ADDRESS_LENGTH)) {
        return undefined;
    }

    if (budget !== undefined && (typeof budget !== "number" || !Number.isSafeInteger(budget) || budget < 1 || budget > FETCH_LIMITS.samplePages)) {
        return undefined;
    }

    const legalPageUrls = legalPageUrlsOf(sentLegalPageUrls);
    const links = linksOf(sentLinks);
    const login = loginOf(sentLogin);
    // A value that is not an area is refused, not read as Germany: a typo would otherwise check a site against the wrong law.
    const area = sentArea === undefined || isLegalArea(sentArea) ? sentArea : "invalid";
    const areaRules = areaRulesOf(sentAreaRules);
    // The owner's statement is a boolean and has meaning only for a Swiss site: a request that sends it for another area, or as anything else, is refused rather than read as unset.
    const euTarget = sentEuTarget === undefined || (typeof sentEuTarget === "boolean" && area === "ch") ? sentEuTarget : "invalid";
    const a11yPages = batchPagesOf(sentPages, url);
    const screenshots = screenshotsOf(sentScreenshots);
    const tabs = tabsOf(sentTabs);
    // The header is read for its shape whatever the check is, and a refused one is repeated nowhere; it is kept for a verified check only.
    const checkHeader = checkHeaderOf(sentCheckHeader);

    // A flag that is not a boolean is refused, not read as unset: a service that sends it for a free check must not get a check that reads without the file.
    if (sentRespectRobots !== undefined && typeof sentRespectRobots !== "boolean") {
        return undefined;
    }

    // The probe is asked for with `true` or not at all: any other value is refused, never read as a yes.
    if (sentExposedFiles !== undefined && typeof sentExposedFiles !== "boolean") {
        return undefined;
    }

    // The evidence screenshots flag is `true` or not at all, like `screenshots`.
    if (sentEvidence !== undefined && typeof sentEvidence !== "boolean") {
        return undefined;
    }

    if (
        checkHeader === "invalid" ||
        screenshots === "invalid" ||
        tabs === "invalid" ||
        links === "invalid" ||
        login === "invalid" ||
        a11yPages === "invalid" ||
        area === "invalid" ||
        areaRules === "invalid" ||
        euTarget === "invalid"
    ) {
        return undefined;
    }

    const input: CheckInput = {
        ...(a11yPages !== undefined && { a11yPages }),
        budget,
        context: areaContext({ ...(area !== undefined && { area }), ...(areaRules !== undefined && { areaRules }), euTarget: euTarget === true }),
        ...(legalPageUrls !== undefined && { legalPageUrls }),
        ...(links !== undefined && { links }),
        locale: locale === "de" ? "de" : "en",
        ...(login !== undefined && { login }),
        pinned,
        ...(sentEvidence === true && { evidence: true as const }),
        ...(sentExposedFiles === true && { exposedFiles: true as const }),
        ...(sentRespectRobots === true && { respectRobots: true as const }),
        rotation,
        ...(screenshots !== undefined && { screenshots }),
        ...(tabs !== undefined && { tabs }),
        url,
    };

    // Only a verified check keeps the header: the free check, and a request that sends it without the probe's flag, read as if none was sent.
    const crawlerVisit = isVerifiedCheck(input) ? crawlerVisitInputOf(sentCrawlerVisit) : undefined;
    const kept = crawlerVisit === undefined ? input : { ...input, crawlerVisit };

    return checkHeader !== undefined && isVerifiedCheck(input) ? { ...kept, checkHeader } : kept;
};

/** The only body type a check takes (the service sends it). */
const JSON_CONTENT_TYPE = /^application\/json\s*(?:;|$)/i;

/** What the server needs besides the check: the secrets that sign a request (none: any caller is answered), the clock and the sender of alerts. */
interface EngineServerOptions {
    /** Reads the pages of a batch, to answer `POST /accessibility`. Injected so the tests do not open a browser. */
    accessibility?: BatchScan;
    deliver?: (input: DeliverInput) => Promise<DeliverResult>;
    /** Logs in alone, to answer "Login testen". Injected so the tests do not open a browser. */
    loginTest?: (origin: string, credentials: LoginCredentials) => Promise<LoginOutcome>;
    /** Takes the one line each finished check and batch leaves (`checkLogLineOf`). Nothing by default; the entry point writes it to standard output. */
    log?: (line: string) => void;
    now?: () => number;
    /** Resolves a host name for the check of the address a request names (`refusedByName`). The system's resolver by default; injected so the tests do not ask DNS. */
    resolve?: ResolveAddresses | undefined;
    secrets?: ReadonlyArray<string>;
}

/** What the server runs with: the options, each with its default, and the check. */
type EngineServerConfig = Required<EngineServerOptions> & { check: Check };

/** One route of the engine: the most its body may be, whether it is never answered without a secret, and what answers it. */
interface Route {
    answer: (config: EngineServerConfig, body: Buffer | undefined, response: ServerResponse) => Promise<void>;
    /** The most a body of this route may be, as a signed declared length: its own cap. */
    limit: number;
    /** True for a route that sends to addresses customers typed in or carries a password: the engine without a secret never answers it. */
    isNeverOpen?: true;
}

/** Every route of the engine, once: the refusals before a body is read, the cap of the body and the answer all read this table. */
const ROUTES: Readonly<Record<string, Route>> = {
    "/accessibility": {
        answer: async ({ accessibility, log, resolve, secrets }, body, response) =>
            answerAccessibility(accessibility, body, response, log, resolve, secrets.length === 0),
        limit: MAX_BATCH_BODY_BYTES,
    },
    "/check": {
        answer: async ({ check, log, resolve, secrets }, body, response) => answerCheck(check, body, response, secrets.length === 0, log, resolve),
        limit: MAX_CHECK_BODY_BYTES,
    },
    "/deliver": {
        answer: async ({ deliver: deliverAlert }, body, response) => answerDelivery(deliverAlert, body, response),
        isNeverOpen: true,
        limit: MAX_SMALL_BODY_BYTES,
    },
    "/login-test": {
        answer: async ({ loginTest, resolve }, body, response) => answerLoginTest(loginTest, body, response, resolve),
        isNeverOpen: true,
        limit: MAX_SMALL_BODY_BYTES,
    },
};

const routeOf = (url: string | undefined): Route | undefined => (url !== undefined && Object.hasOwn(ROUTES, url) ? ROUTES[url] : undefined);

/** The most a route's body may be, as a signed declared length: each route's own cap, and the small one for an address that is no route. */
const bodyLimitOf = (url: string | undefined): number => routeOf(url)?.limit ?? MAX_SMALL_BODY_BYTES;

/** Refuses a request whose body is not read, and closes the connection with the answer: the rest of the body is never taken. */
const refuse = (response: ServerResponse, status: number, error: string): undefined => {
    response.setHeader("connection", "close");
    send(response, status, { error });

    return undefined;
};

/**
 * The body of a request that may be answered, or undefined once it was refused (the refusal is sent). With a secret, a request is the service's
 * or nothing: it must carry the body and length signatures in their format and the clock window before its body is read, so it cannot hold the
 * connection open by sending one slowly, and its body must verify. The declared length (`x-engine-body-length`, with its own signature over the
 * timestamp and the length, checked from the headers alone) is required: a length over the route's cap is a 413 with no byte read, one the
 * headers contradict (`content-length`) or that the body does not fill exactly is a 400, and exactly that many bytes are read. A request without
 * the signed length is refused with 401 before any byte of its body is read.
 *
 * An engine without a secret is a loopback engine of a developer, which only its own machine reaches: it takes any body up to the route's cap.
 * The answer never says which part of the signature failed.
 */
const readAuthorised = async (
    secrets: ReadonlyArray<string>,
    now: () => number,
    request: IncomingMessage,
    response: ServerResponse,
): Promise<{ body: Buffer | undefined } | undefined> => {
    const timestamp = headerOf(request, TIMESTAMP_HEADER);
    const signature = headerOf(request, SIGNATURE_HEADER);
    const isOpen = secrets.length === 0;

    if (!isOpen && signatureOf(timestamp, signature, now()) === undefined) {
        return refuse(response, 401, "unauthorized");
    }

    const route = bodyLimitOf(request.url);
    const promised = headerOf(request, "content-length");
    const declaredHeader = headerOf(request, LENGTH_HEADER);
    const declared = isOpen ? undefined : lengthOf(declaredHeader);

    if (!isOpen) {
        // No declared length, or one whose signature does not verify: refused before any body is read.
        if (
            declaredHeader === undefined ||
            declared === undefined ||
            !isSignedLength(secrets, { length: declared, signature: headerOf(request, LENGTH_SIGNATURE_HEADER), timestamp }, now())
        ) {
            return refuse(response, 401, "unauthorized");
        }

        if (declared > route) {
            return refuse(response, 413, "payload_too_large");
        }

        if (promised !== undefined && Number(promised) !== declared) {
            return refuse(response, 400, "length_mismatch");
        }
    }

    // A body that is promised over the limit is not read at all; one that is sent without a length is cut at the limit.
    const limit = isOpen ? route : (declared as number);

    if (Number(promised ?? 0) > limit) {
        return refuse(response, 413, "payload_too_large");
    }

    const body = await readBody(request, limit);

    if (body === undefined) {
        // Over the limit while it was read: the rest is not taken, so the connection is closed with the answer.
        response.setHeader("connection", "close");

        return isOpen ? { body } : refuse(response, 400, "length_mismatch");
    }

    if (isOpen) {
        return { body };
    }

    if (body.length !== declared) {
        return refuse(response, 400, "length_mismatch");
    }

    return isSignedRequest(secrets, { body, signature, timestamp }, now()) ? { body } : refuse(response, 401, "unauthorized");
};

/** The route a request may go on to, or what it is refused for before its body is read, as the answer to send. */
const admit = (request: IncomingMessage, secrets: ReadonlyArray<string>): { route: Route } | { error: string; status: number } => {
    const route = request.method === "POST" ? routeOf(request.url) : undefined;

    if (route === undefined) {
        return { error: "not_found", status: 404 };
    }

    // A check with no secret is the developer's loopback engine. A delivery sends to addresses customers typed in, and a login test carries a password: they are never open.
    if (route.isNeverOpen === true && secrets.length === 0) {
        return { error: "engine_secret_required", status: 503 };
    }

    // A page in a browser can send a body of another type to a loopback engine without a preflight; the service sends JSON.
    return JSON_CONTENT_TYPE.test(headerOf(request, "content-type") ?? "") ? { route } : { error: "unsupported_media_type", status: 415 };
};

const answerDelivery = async (
    deliverAlert: (input: DeliverInput) => Promise<DeliverResult>,
    body: Buffer | undefined,
    response: ServerResponse,
): Promise<void> => {
    const delivery = body === undefined ? undefined : parseDeliverInput(parseJson(body));

    send(response, delivery === undefined ? 400 : 200, delivery === undefined ? { error: "bad_request" } : await deliverAlert(delivery));
};

/** How long the front door waits for the name of a start address to resolve. */
const FRONT_DOOR_RESOLVE_MS = 3000;

/**
 * True when the host name of an address that passed `checkUrl` resolves to an address that is not public (one answer is enough), so the engine does not
 * start on it: a public name that points into a private network (`10.0.0.1.nip.io`, `localtest.me`) is refused here like the literal address is, with
 * the same reason. A name that does not resolve, answers with nothing or whose lookup fails or times out is not refused here: it is `site_unreachable`
 * as before, and every connection of the check resolves and judges the name again and refuses on any doubt (`createGuardedLookup`, `createRequestGuard`).
 */
const refusedByName = async (url: URL, resolve: ResolveAddresses | undefined): Promise<boolean> =>
    (await judgeHost(url.hostname, resolve, FRONT_DOOR_RESOLVE_MS)).verdict === "private";

/** Logs in with a test account's details, and nothing else. Answers a fixed code. */
const defaultLoginTest = async (origin: string, credentials: LoginCredentials): Promise<LoginOutcome> => {
    const scan = await settle(async () => scanLoggedIn(origin, { credentials, paths: [] }));

    return scan?.outcome ?? "unavailable";
};

/**
 * The login test of a verified site carries the site's check header like the batches do (`check-header.ts`): the browser page that logs in goes through the guard's protocol
 * session, which adds it to requests for the site's own https origin only. `/login-test` has no flag of its own that says the site is verified, as `/check` has `exposedFiles`:
 * it relies on the signed service, since the route is never open and the service sends the header for a site whose domain is confirmed only. A request that also says it follows
 * robots.txt is the free check's, which never gets the header, and is refused here as there.
 */
const answerLoginTest = async (
    loginTest: (origin: string, credentials: LoginCredentials) => Promise<LoginOutcome>,
    body: Buffer | undefined,
    response: ServerResponse,
    resolve?: ResolveAddresses,
): Promise<void> => {
    const {
        checkHeader: sentCheckHeader,
        credentials,
        respectRobots,
        url,
    } = (body === undefined ? {} : (parseJson(body) ?? {})) as { checkHeader?: unknown; credentials?: unknown; respectRobots?: unknown; url?: unknown };
    const parsed = credentialsOf(credentials);
    const checkHeader = checkHeaderOf(sentCheckHeader);
    const checked = typeof url === "string" ? checkUrl(withScheme(url)) : undefined;
    const isFollowingRobots = respectRobots !== undefined && respectRobots !== false;

    if (
        parsed === undefined ||
        checkHeader === "invalid" ||
        (checkHeader !== undefined && isFollowingRobots) ||
        checked === undefined ||
        "error" in checked ||
        (await refusedByName(checked.url, resolve))
    ) {
        send(response, 400, { error: "bad_request" });

        return;
    }

    const grant = checkHeader === undefined ? undefined : grantFor(checkHeader, checked.url.origin);

    const answer = { outcome: await withCheckHeader(grant, async () => loginTest(checked.url.origin, parsed)) };

    send(response, 200, withoutCheckHeader(answer, checkHeader));
};

/** Reads the pages of a batch in the browser, and nothing else of a check: the scan alone, without probes (batches never run them). */
const defaultBatchScan: BatchScan = async (origin, { pages, screenshots, tabs }) => {
    if (process.env.ENGINE_BROWSER === "0") {
        return { error: "browser_unavailable", ok: false };
    }

    return (await settle(async () => scanBatch(origin, pages, { screenshots, tabs }, { probes: false }))) ?? { error: "browser_unavailable", ok: false };
};

/**
 * Answers with the pages a batch read and the addresses it started on, or with the scan's error code. Like a check, a batch for an address the
 * engine may not read is answered as refused; a page that is not on that site is a bad request. The answer is data for the service to hand
 * back in `a11yPages` of the check of the same run: it is not sealed and not a report. When the request asks (`screenshots: true`), the pictures of the
 * pages' violations come in `shots` by page and selector, as a check answers them (same masking and skips: they are the scan's own).
 */
const answerAccessibility = async (
    scanBatch: BatchScan,
    body: Buffer | undefined,
    response: ServerResponse,
    log: (line: string) => void,
    resolve: ResolveAddresses | undefined,
    isOpen: boolean,
): Promise<void> => {
    const input = body === undefined ? undefined : parseBatchInput(parseJson(body));
    const checked = input === undefined ? undefined : checkUrl(withScheme(input.origin));

    if (input === undefined || checked === undefined) {
        send(response, 400, { error: "bad_request" });

        return;
    }

    // The header is the service's, signed, or nothing: a local engine without a secret never takes one.
    if (isOpen && input.checkHeader !== undefined) {
        send(response, 503, { error: "engine_secret_required" });

        return;
    }

    if ("error" in checked) {
        send(response, 200, { reason: checked.error, refused: "checkUrl" });

        return;
    }

    if (await refusedByName(checked.url, resolve)) {
        send(response, 200, { reason: "blocked_host", refused: "checkUrl" });

        return;
    }

    const { origin } = checked.url;

    if (!isOnSiteOf(origin, input.pages)) {
        send(response, 400, { error: "bad_request" });

        return;
    }

    const started = Date.now();
    const timeline = createTimeline();
    const grant = input.checkHeader === undefined ? undefined : grantFor(input.checkHeader, origin);
    const outcome = await withHostLedger(async () =>
        withCheckHeader(grant, async () =>
            withTimeline(timeline, async () =>
                measured("accessibility", async () => scanBatch(origin, { pages: input.pages, screenshots: input.screenshots, tabs: input.tabs })),
            ),
        ),
    );

    if (!outcome.ok) {
        writeLog(log, "accessibility", origin, Date.now() - started, batchDiagnosticsOf(timeline.read()), outcome.error);
        send(response, 200, { error: outcome.error });

        return;
    }

    // The pictures come next to the pages, as the check answers them, never inside them: the service hands the pages back in `a11yPages`, which carry none.
    const shots = input.screenshots === true ? collectShots(outcome.scan) : [];
    const pages = input.screenshots === true ? outcome.scan.pages.map((page) => withoutPageShots(page)) : outcome.scan.pages;

    const diagnostics = batchDiagnosticsOf(timeline.read());
    const ms = Date.now() - started;

    writeLog(log, "accessibility", origin, ms, diagnostics);
    send(response, 200, withoutCheckHeader({ attempted: outcome.attempted, diagnostics, ms, pages, ...(shots.length > 0 && { shots }) }, input.checkHeader));
};

const answerCheck = async (
    check: Check,
    body: Buffer | undefined,
    response: ServerResponse,
    isOpen: boolean,
    log: (line: string) => void,
    resolve?: ResolveAddresses,
): Promise<void> => {
    const sent = body === undefined ? undefined : parseJson(body);
    const input = sent === undefined ? undefined : parseInput(sent);

    if (input === undefined) {
        send(response, 400, { error: "bad_request" });

        return;
    }

    // A request that carries a password or the check header is the service's, signed, or nothing: a local engine without a secret never takes one. The header counts as carried when it was sent, also for a check that would drop it.
    if (isOpen && ((input.login !== undefined && "credentials" in input.login) || (isRecord(sent) && sent.checkHeader !== undefined))) {
        send(response, 503, { error: "engine_secret_required" });

        return;
    }

    const checked = checkUrl(withScheme(input.url));

    if ("error" in checked) {
        send(response, 200, { reason: checked.error, refused: "checkUrl" });

        return;
    }

    if (await refusedByName(checked.url, resolve)) {
        send(response, 200, { reason: "blocked_host", refused: "checkUrl" });

        return;
    }

    const started = Date.now();
    const result = await check(checked.url.origin, input).catch((error: unknown) => {
        // A name only, as the 500 answer gives: a message could carry a fetched page's content.
        writeLog(log, "check", checked.url.origin, Date.now() - started, undefined, `error:${error instanceof Error ? error.name : "unknown"}`);

        throw error;
    });
    const ms = Date.now() - started;

    // A site whose robots.txt closes it to the check: there is no report, which the service answers as a refusal of its own and not as a failed check.
    if (result.robotsBlocked !== undefined) {
        writeLog(log, "check", checked.url.origin, ms, undefined, `robots-blocked:${result.robotsBlocked}`);
        send(response, 200, { robotsApplied: true, robotsBlocked: result.robotsBlocked });

        return;
    }

    if (result.diagnostics !== undefined) {
        writeLog(log, "check", checked.url.origin, ms, result.diagnostics);
    }

    send(
        response,
        200,
        withoutCheckHeader(
            {
                ...(result.crawlerVisit !== undefined && { crawlerVisit: result.crawlerVisit }),
                ...(result.diagnostics !== undefined && { diagnostics: result.diagnostics }),
                ...(result.elsewhere !== undefined && { elsewhere: result.elsewhere }),
                inventory: result.inventory,
                links: result.links,
                ...(result.login !== undefined && { login: result.login }),
                ms,
                pageFacts: result.pageFacts,
                report: result.report,
                ...(result.evidence !== undefined && result.evidence.length > 0 && { evidence: result.evidence }),
                ...(result.robotsApplied === true && { robotsApplied: true }),
                ...(result.shots !== undefined && result.shots.length > 0 && { shots: result.shots }),
                startLoaded: result.startLoaded,
            },
            input.checkHeader,
        ),
    );
};

const handle = async (config: EngineServerConfig, request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
        if (request.method === "GET" && request.url === "/health") {
            send(response, 200, { ok: true });

            return;
        }

        const admitted = admit(request, config.secrets);

        if (!("route" in admitted)) {
            send(response, admitted.status, { error: admitted.error });

            return;
        }

        const authorised = await readAuthorised(config.secrets, config.now, request, response);

        if (authorised === undefined) {
            return;
        }

        await admitted.route.answer(config, authorised.body, response);
    } catch (error) {
        // A name only: a stack or message could carry a fetched page's content.
        send(response, 500, { error: "engine_error", name: error instanceof Error ? error.name : "unknown" });
    }
};

/** What a client may take to send its headers and its whole request (a check's answer takes longer, and is not part of it). */
const REQUEST_TIMEOUT_MS = 10_000;

const createEngineServer = (
    check: Check = defaultCheck,
    {
        accessibility = defaultBatchScan,
        deliver: deliverAlert = deliver,
        log = () => undefined,
        loginTest = defaultLoginTest,
        now = Date.now,
        resolve,
        secrets = engineSecrets(process.env),
    }: EngineServerOptions = {},
): Server => {
    const config: EngineServerConfig = { accessibility, check, deliver: deliverAlert, log, loginTest, now, resolve, secrets };
    const server = createServer((request, response) => {
        void handle(config, request, response);
    });

    server.headersTimeout = REQUEST_TIMEOUT_MS;
    server.requestTimeout = REQUEST_TIMEOUT_MS;

    return server;
};

/**
 * Starts the engine on `ENGINE_HOST` and `ENGINE_PORT`, or says why it must not (see `startupRefusal`, and `selfCheck`, which lists what
 * is wrong with the install, one line each): the caller prints the reason and exits non-zero. Without a `selfCheck` nothing is checked; the
 * entry point below passes `selfCheckFailures`, so a deployed engine never listens with an install that would answer wrongly.
 */
const startEngine = (
    env: NodeJS.ProcessEnv,
    check: Check = defaultCheck,
    selfCheck: (env: NodeJS.ProcessEnv) => string[] = () => [],
): { refusal: string } | { server: Server } => {
    const host = env.ENGINE_HOST ?? "127.0.0.1";
    const refusal = startupRefusal(host, env);

    if (refusal !== undefined) {
        return { refusal };
    }

    const failures = selfCheck(env);

    if (failures.length > 0) {
        return { refusal: failures.join("\n") };
    }

    return {
        server: createEngineServer(check, { log: (line) => process.stdout.write(`${line}\n`), secrets: engineSecrets(env) }).listen(
            Number(env.ENGINE_PORT ?? 8090),
            host,
        ),
    };
};

/**
 * What the engine does when the platform signals it to stop (the idle sleep, a redeploy, the hard timeout): it takes no new connection, lets the
 * requests in flight finish, and then exits 0. Left to the default, SIGTERM ends the process by the signal and the container reports exit 143,
 * which the service's logs record as a failure although it was a normal stop. `afterClose` (the pinning proxy's stop) runs once the server has closed, which is
 * after the checks in flight have finished with their browsers: stopping the proxy at the signal would cut the connections of a check that is still running.
 */
const stopOnSignal = (server: Server, exit: (code: number) => void = (code) => process.exit(code), afterClose?: () => Promise<void>): void => {
    server.close(() => {
        if (afterClose === undefined) {
            exit(0);

            return;
        }

        void afterClose()
            .catch(() => undefined)
            .finally(() => {
                exit(0);
            });
    });
};

/** Makes the stop signal of the platform stop the server (`stopOnSignal`): the one place the process is wired to it, so a test can emit the signal on its own emitter. */
const installStopHandler = (emitter: EventEmitter, server: Server, exit?: (code: number) => void, afterClose?: () => Promise<void>): void => {
    emitter.once("SIGTERM", () => {
        stopOnSignal(server, exit, afterClose);
    });
};

/** The most refusals of the pinning proxy the engine writes a line for in one window; a page that asks for a new refused host in every request must not fill the log. Later ones are counted, and the summary line says how many. */
const MAX_REFUSAL_LINES = 100;
const SUMMARY_WINDOW_MS = 60_000;

/** A host as a log line shows it: printable ASCII only (the proxy refuses a host with other characters as `invalid-host`, and the bytes are the page's), cut short. */
const loggable = (host: string): string => host.replaceAll(/[^\u0020-\u007E]/gu, "?").slice(0, 100);

interface PinningOptions {
    /** Starts the proxies' pool. Defaults to `createPinnedProxyPool`. */
    start?: ((options: PinnedProxyPoolOptions) => PinnedProxyPool) | undefined;
    /** How long a window of refusal lines and the summary line after it last. */
    windowMs?: number | undefined;
}

/**
 * Starts the pinning proxies when `ENGINE_PINNED_PROXY=1` asks for them, before the engine listens, and says in one line what is in effect. A proxy is started for each browser that is launched (`createPinnedProxyPool`),
 * and one is started and stopped here, so that an engine that cannot listen on its own loopback does not start at all: `{ failed: true }`, and the caller prints the line and exits non-zero, so a deploy that cannot pin fails
 * instead of running with every browser step not tested. A refusal is told to the browser steps (`reportPinRefused`, so the step that loaded the page ends `blocked`) and logged as the host, the port and a fixed reason, never a URL,
 * at most `MAX_REFUSAL_LINES` a window; every window with a refusal ends with a summary line of the counters. It stops with `stop`. Undefined when pinning is off.
 *
 * It combines with the peer-address check (`ENGINE_PEER_CHECK`) like this: pinning on turns the check off by design (the address a response came from is the proxy's own), pinning off leaves it as configured.
 */
const startPinning = async (
    env: NodeJS.ProcessEnv,
    log: (line: string) => void,
    { start = createPinnedProxyPool, windowMs = SUMMARY_WINDOW_MS }: PinningOptions = {},
): Promise<{ failed: true } | { stop: () => Promise<void> } | undefined> => {
    if (!isPinningAsked(env)) {
        log("engine pinned proxy: off (the peer check runs as ENGINE_PEER_CHECK says)");

        return undefined;
    }

    let lines = 0;
    let refusals = 0;
    let pool: PinnedProxyPool | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;

    try {
        pool = start({
            onRefused: (refusal) => {
                reportPinRefused({ host: refusal.host, port: refusal.port, proxyPort: refusal.proxyPort });
                refusals += 1;

                if (lines < MAX_REFUSAL_LINES) {
                    lines += 1;
                    log(`engine pinned proxy refused ${loggable(refusal.host)}:${String(refusal.port)} (${refusal.reason})`);
                }
            },
        });

        // A listener that cannot be had is found here, not on the first check.
        await (await pool.acquire()).release();

        const running = pool;

        setPinnedProxyProvider(async () => running.acquire());
        timer = setInterval(() => {
            if (refusals > 0) {
                const { dropped, lookups, refused } = running.stats();

                log(
                    `engine pinned proxy, last window: ${String(refusals)} refusals (${String(refusals - lines)} not logged); all time: address-not-public ${String(refused["address-not-public"])}, name-not-public ${String(refused["name-not-public"])}, invalid-host ${String(refused["invalid-host"])}, port-zero ${String(refused["port-zero"])}; clients dropped at a limit ${String(dropped)}; lookups running or waiting ${String(lookups.active)}`,
                );
            }

            lines = 0;
            refusals = 0;
        }, windowMs);
        timer.unref();
        log("engine pinned proxy: on (a proxy on 127.0.0.1 for each browser); the peer check is off by design while it is on");

        return {
            stop: async () => {
                clearInterval(timer);
                setPinnedProxyProvider(undefined);
                await running.stop();
            },
        };
    } catch {
        clearInterval(timer);
        await pool?.stop().catch(() => undefined);
        log("engine pinned proxy: asked for (ENGINE_PINNED_PROXY=1) and it did not start; the engine does not start");

        return { failed: true };
    }
};

const isEntryPoint = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
    void (async () => {
        // The proxy first, so no check is answered before it can be used.
        const pinning = await startPinning(process.env, (line) => process.stdout.write(`${line}\n`));

        // Asked for and not started: the deploy fails, rather than the engine running with every browser step not tested.
        if (pinning !== undefined && "failed" in pinning) {
            process.exitCode = 1;

            return;
        }

        const started = startEngine(process.env, defaultCheck, selfCheckFailures);

        if ("refusal" in started) {
            await pinning?.stop();
            process.stderr.write(`${started.refusal}\n`);
            process.exitCode = 1;

            return;
        }

        installStopHandler(process, started.server, undefined, pinning?.stop);
        started.server.once("listening", () => {
            const bound = started.server.address();

            process.stdout.write(
                `engine ready on http://${process.env.ENGINE_HOST ?? "127.0.0.1"}:${typeof bound === "object" && bound !== null ? String(bound.port) : ""}${engineSecrets(process.env).length > 0 ? " (answers signed requests only)" : ""}\n`,
            );
        });
    })();
}

export { startEngine };
export type { Check, CheckInput, CheckResult, EngineServerOptions, LoginInput };
export {
    AFTER_BROWSER_RESERVE_MS,
    afterBrowserSteps,
    bodyLimitOf,
    budgetsAfterBrowser,
    CHECK_LIMIT_MS,
    checkWith,
    CONSENT_WINDOW_MS,
    MIN_SCAN_MS,
    createEngineServer,
    defaultCheck,
    linkOptionsOf,
    MAX_BATCH_BODY_BYTES,
    MAX_BODY_BYTES,
    MAX_CHECK_BODY_BYTES,
    MAX_SMALL_BODY_BYTES,
    installStopHandler,
    parseInput,
    REPORT_RESERVE_MS,
    startPinning,
    stopOnSignal,
};
