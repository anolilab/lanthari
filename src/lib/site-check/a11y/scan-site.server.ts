import type { Browser, BrowserContext } from "playwright-core";

import type { AddressPolicy } from "@/lib/public-url/url";
import informationPageFacts from "@/lib/site-check/a11y/information-page";
import { notScannedPage } from "@/lib/site-check/a11y/page";
import { MAX_PROBE_MS, runProbes } from "@/lib/site-check/a11y/probes.server";
import { AXE_VERSION, ruleMetadata, scanPage } from "@/lib/site-check/a11y/run.server";
import type { SelectedPage } from "@/lib/site-check/a11y/select-pages";
import { PAGE_SELECTION_SCAN, selectPages } from "@/lib/site-check/a11y/select-pages";
import type { ShotCounter } from "@/lib/site-check/a11y/shots.server";
import { addShots, createShotCounter, shotBudget } from "@/lib/site-check/a11y/shots.server";
import type { A11yPage, AccessibilityScan, InformationPageFacts } from "@/lib/site-check/a11y/types";
import { MAX_GIVEN_PAGES, MAX_TABS } from "@/lib/site-check/a11y/types";
import type { Register } from "@/lib/site-check/capture/browser-session";
import {
    challengeFacts,
    closeAll,
    CONTEXT_OPTIONS,
    guardedPage,
    loadDocument,
    openBrowser,
    runWithinDeadline,
    withPageVerdict,
} from "@/lib/site-check/capture/browser-session";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { isChallengePage } from "@/lib/site-check/capture/challenge";
import type { RequestGuardOptions } from "@/lib/site-check/capture/guard";
import { createRequestGuard, GuardUnavailableError } from "@/lib/site-check/capture/guard";
import { isAllowedUrl, isEverythingAllowed, isNothingAllowed, robotsAllows } from "@/lib/site-check/discover/robots";
import { allowsOfScan } from "@/lib/site-check/discover/robots-gate.server";
import { createFetcher, scanSite, USER_AGENT } from "@/lib/site-check/fetch.server";
import type { HttpScan, NotRunReason } from "@/lib/site-check/http-types";
import { hostWithoutWwwOfUrl, incompleteFor, isOnSite, startPage, urlKey } from "@/lib/site-check/scan/scan";
import { isRobotsTxt } from "@/lib/site-check/scan/sitemap";

/**
 * Scans the pages of one site for accessibility in a hosted browser. The site is loaded over HTTP first, as small as the
 * page selection allows, the pages are picked from it (`selectPages`), and then one browser connection loads them, one to three at a time
 * (`tabs`), each in a context of its own, and runs axe on each. A caller that names the pages (`scanBatch`) skips the loader and the selection. The whole run stays inside one budget that a deadline enforces: when it runs out the
 * context and the browser are closed, and every page that was not reached is a page that was not scanned with the reason,
 * never a missing result. The guard is the one of the consent capture (public addresses only, frames from other sites
 * refused), so a link on the checked site cannot lead the browser to the server's own network.
 */

/** The function limit is 60 seconds; the rest is for sealing the ticket and the answer. */
const TOTAL_BUDGET_MS = 45_000;
/** What the page loader may take of it. */
const HTTP_BUDGET_MS = 10_000;
const HTTP_REQUEST_TIMEOUT_MS = 6000;
const NAVIGATION_TIMEOUT_MS = 9000;
const SETTLE_MS = 800;
/** Kept back for closing the context and the browser. */
const CLOSE_RESERVE_MS = 1500;
/** A page is not started with less time than this. */
const MIN_PAGE_MS = 4000;
/** The most one page's axe passes may take. */
const MAX_SCAN_MS = 15_000;
const MIN_SCAN_MS = 2500;
/** The probes run on the first pages of the selection, as many as the sample's decision names (the start page and the four after it). */
const PROBE_PAGES = 5;
/** What each page still to come keeps back from the probes of the one before it: about what a page takes (its load and its axe passes). */
const PAGE_RESERVE_MS = 3000;
/**
 * The most of what a page has left that the pages after it and the probes may keep back from its pictures. A full sample or a batch of 60 pages
 * reserves more than the whole budget for the pages to come, so without this cap the first pages, and in a batch every page, would take no picture
 * at all. A quarter of the page's time at most is open to the pictures, and they stop `SHOT_RESERVE_MS` before it ends as they always did.
 */
const MAX_RESERVED_SHARE = 0.75;

/** The seams a test replaces, and the limits it sets: what the caller asks of a scan is `ScanRequest`. */
interface ScanDependencies extends RequestGuardOptions {
    /** Total time for the run, the page loader included. Defaults to 45 seconds. */
    budgetMs?: number | undefined;
    /** Loads the site over HTTP within the time given. Defaults to the guarded page loader. */
    load?: ((origin: string, budgetMs: number) => Promise<HttpScan>) | undefined;
    /** What the probes of one page may take, at most 8 seconds (the default). */
    probeCapMs?: number | undefined;
    /**
     * What the site's robots.txt allows the check to read, for the pages of a batch (`scanBatch`): given the address, whether it may be read. Defaults to
     * reading robots.txt of the site, with the same reading as the page loader (`discover/robots.ts`): a server error or no answer closes the site.
     */
    robots?: ((origin: string, budgetMs: number) => Promise<(url: string) => boolean>) | undefined;
    /** How many pages the probes run on, counted from the first, a document excepted. Defaults to 5. */
    probePages?: number | undefined;
    /**
     * Follow the site's robots.txt for the pages of the sample (`scanSample`), as the one-off free check does: the page loader reads nothing the file closes, and a page it
     * closes is not opened in the browser but comes back as a page that was not read. `isDocumentAllowed` asks whether the check may read a document the browser requests for
     * a page of the scan, its redirects included (the robots.txt of the address's own host decides); the caller owns the files it reads. Without `respectRobots` the pages are
     * picked and scanned whatever the file says.
     */
    respectRobots?: { isDocumentAllowed: (url: string) => Promise<boolean> } | undefined;
    /** False runs axe only. Defaults to true. */
    probes?: boolean | undefined;
    /** The wait after a load for the page's scripts. Defaults to 0.8 seconds. */
    settleMs?: number | undefined;
    /** Where the browser comes from. Defaults to the endpoint in the environment, or the local browser in development. */
    source?: BrowserSource | undefined;
}

/** What a caller asks of one scan, apart from the seams a test replaces (`ScanDependencies`). */
interface ScanRequest {
    /**
     * Take a clipped, highlighted picture of the first element of each violated rule of a page, as `shot` on that node (`shots.server.ts`): at most 30
     * for the whole scan, in memory only, form controls masked. Only inside the time a page has left; a picture that fails is left out. Only `true` asks.
     */
    screenshots?: true | undefined;
    /** How many pages are read side by side, each in a context of its own: 1 to 3. Defaults to 1, the pages one after the other. */
    tabs?: number | undefined;
}

/** What a scan of the sample or of a batch comes to: `attempted` holds the addresses a page was started on, in the order of the scan, the ones that failed or ran out of time included; the pages the time did not reach are not in it. */
type ScanResult = { attempted: string[]; ok: true; scan: AccessibilityScan };

/** The sample of a site: the page loader found no start page to read (`load_failed`, with the reason when the page was a challenge), or there is no browser. */
type SampleOutcome = { error: "browser_unavailable"; ok: false } | { error: "load_failed"; ok: false; reason?: "challenge-page" } | ScanResult;

/** The pages of a batch: the caller named none that the scan may take (`no_pages`), or there is no browser. */
type BatchOutcome = { error: "browser_unavailable" | "no_pages"; ok: false } | ScanResult;

interface Scanned {
    attempted: string[];
    pages: A11yPage[];
}

/** The test of a site's robots.txt for the pages of a batch, read as the page loader reads it (`robotsPolicy` in `discover/scan-site.server.ts`). */
const readRobots = async (origin: string, budgetMs: number, dependencies: ScanDependencies): Promise<(url: string) => boolean> => {
    const { resolve } = dependencies;
    // The browser's guard asks for addresses only; the page loader's resolver also tells the family.
    const resolveWithFamily =
        resolve === undefined
            ? undefined
            : async (host: string) => (await resolve(host)).map(({ address }) => ({ address, family: address.includes(":") ? 6 : 4 }));
    const fetcher = createFetcher({
        deadlineMs: budgetMs,
        policy: dependencies.policy,
        requestTimeoutMs: Math.min(HTTP_REQUEST_TIMEOUT_MS, budgetMs),
        resolve: resolveWithFamily,
    });

    try {
        const outcome = await fetcher.get(`${new URL(origin).origin}/robots.txt`, "robots", { site: hostWithoutWwwOfUrl(origin) });
        const robots = "page" in outcome ? outcome.page : undefined;

        if (robots === undefined || robots.status >= 500) {
            return (url) => isAllowedUrl(isNothingAllowed, url);
        }

        const isPathAllowed = isRobotsTxt(robots) ? robotsAllows(robots.body, USER_AGENT) : isEverythingAllowed;

        return (url) => isAllowedUrl(isPathAllowed, url);
    } finally {
        fetcher.dispose();
    }
};

const loadOverHttp = async (origin: string, budgetMs: number, policy?: AddressPolicy, respectRobots?: true): Promise<HttpScan> =>
    scanSite(
        origin,
        { deadlineMs: budgetMs, policy, requestTimeoutMs: Math.min(HTTP_REQUEST_TIMEOUT_MS, budgetMs) },
        respectRobots === true ? { ...PAGE_SELECTION_SCAN, respectRobots } : PAGE_SELECTION_SCAN,
    );

/**
 * Loads one address in a context of its own and scans it. A new context per address, closed when the address is done: a
 * load that was refused leaves the browser's error page pending on its page, which would interrupt the next load on that
 * page. A scan that timed out cannot be cancelled either, and closing its context ends it.
 */
const scanAddress = async (
    browser: Browser,
    entry: SelectedPage,
    left: number,
    dependencies: ScanDependencies,
    register: Register,
    /** Whether the probes run on this page, how much time the pages after it need at the least, and the scan's count of pictures (none when they are off). */
    { isProbed, reserveMs, shots }: { isProbed: boolean; reserveMs: number; shots: ShotCounter | undefined },
): Promise<A11yPage> => {
    const failed = (reason: NotRunReason): A11yPage => notScannedPage(entry.url, entry.role, reason);
    const stopAt = Date.now() + left;
    const remaining = (): number => stopAt - Date.now();

    // No user agent is set: the browser's own is the one a visitor would send, and a mismatched one gets a challenge page.
    const context: BrowserContext = await browser.newContext(CONTEXT_OPTIONS);

    register(context);

    try {
        // A guard of its own for each page, so what it counts (the hosts it looked up, at most `MAX_HOSTS_PER_GUARD`) is the page's and not the scan's.
        const check = createRequestGuard({ allow: dependencies.allow, policy: dependencies.policy, resolve: dependencies.resolve });
        const { guarded, refusal } = await guardedPage(context, check, dependencies.respectRobots?.isDocumentAllowed);
        const { page } = guarded;

        // The page may have gone to another host, a closed or a refused address, or a late response may have come from a non-public address, after the load was judged: nothing it showed is used then.
        return await withPageVerdict(
            guarded,
            refusal,
            async (): Promise<A11yPage> => {
                const loaded = await loadDocument(guarded, refusal, entry.url, Math.min(NAVIGATION_TIMEOUT_MS, left - MIN_SCAN_MS));

                if (typeof loaded === "string") {
                    return failed(loaded);
                }

                const settle = Math.min(dependencies.settleMs ?? SETTLE_MS, remaining() - MIN_SCAN_MS);

                await page.waitForTimeout(Math.max(0, settle));

                if (remaining() < MIN_SCAN_MS) {
                    return failed("deadline");
                }

                const facts = await page.evaluate(challengeFacts);
                const isChallenge = isChallengePage({
                    hasMarker: facts.hasMarker,
                    headers: loaded.headers(),
                    status: loaded.status(),
                    textLength: facts.textLength,
                    title: facts.title,
                });

                if (isChallenge) {
                    return failed("challenge-page");
                }

                // Filed under the address that was selected, which the information facts use too, not the one a redirect led to.
                let scanned = { ...(await scanPage(page, entry.role, { timeoutMs: Math.min(MAX_SCAN_MS, remaining()) })), url: entry.url };

                if (shots !== undefined && scanned.state === "scanned") {
                    // The probes that follow keep their time: a probed page gives the pictures only what is left beyond the probes' cap.
                    const probeMs = isProbed ? (dependencies.probeCapMs ?? MAX_PROBE_MS) : 0;
                    const keptBack = Math.min(reserveMs + probeMs, Math.floor(remaining() * MAX_RESERVED_SHARE));
                    const taken = await addShots(page, scanned, { budgetMs: shotBudget(remaining(), keptBack), counter: shots });

                    scanned = taken.page;

                    // A page that may not be as it was found is not given to the probes.
                    if (!taken.clean) {
                        return scanned;
                    }
                }

                if (!isProbed || scanned.state !== "scanned") {
                    return scanned;
                }

                // What axe found stays, whatever the probes do: they get what is left after the pages still to come have their minimum.
                try {
                    const probes = await runProbes(page, { budgetMs: Math.min(dependencies.probeCapMs ?? MAX_PROBE_MS, remaining() - reserveMs) });

                    return { ...scanned, probes };
                } catch {
                    return scanned;
                }
            },
            failed,
        );
    } catch (error) {
        // A browser that cannot be guarded cannot scan any page: that is for the whole scan to answer, not for this page.
        if (error instanceof GuardUnavailableError) {
            throw error;
        }

        return failed("error");
    } finally {
        await closeAll([context]);
    }
};

/**
 * The pages of the selection, scanned on one browser connection by `tabs` workers that take them from a queue, the results in the order of the selection.
 * Undefined when there is no browser at all, or none that can be guarded: every page would fail the same way.
 */
const scanSelected = async (
    selected: ReadonlyArray<SelectedPage>,
    request: ScanRequest,
    dependencies: ScanDependencies,
    deadline: number,
): Promise<Scanned | undefined> => {
    // A document is never loaded as a page; the rest are filled in as they are scanned.
    const results: (A11yPage | undefined)[] = selected.map((entry) => (entry.role === "document" ? notScannedPage(entry.url, "document") : undefined));
    // What was not reached is filled in with the reason, as it stands at this moment.
    const withReason = (reason: NotRunReason): A11yPage[] => selected.map((entry, index) => results[index] ?? notScannedPage(entry.url, entry.role, reason));
    // The pages a worker took, whether or not they finished.
    const started = new Set<number>();
    const scanned = (reason: NotRunReason): Scanned => {
        return { attempted: selected.filter((_entry, index) => started.has(index)).map((entry) => entry.url), pages: withReason(reason) };
    };

    return runWithinDeadline(
        deadline - Date.now(),
        async (register) => {
            try {
                const browser = await openBrowser(dependencies.source ?? createBrowserSource());

                if (browser === undefined) {
                    return undefined;
                }

                register(browser);

                // The pages to read, each with its place in the selection and its place among the pages that are loaded.
                const queue = selected.flatMap((entry, index) => (entry.role === "document" ? [] : [{ entry, index }]));
                const tabs = Math.max(1, Math.min(MAX_TABS, Math.floor(request.tabs ?? 1) || 1));
                const shots = request.screenshots === true ? createShotCounter() : undefined;
                let next = 0;
                // Why the pages that were not reached were not, and the first thing that went wrong in a worker.
                let stoppedFor: NotRunReason | undefined;
                let failure: unknown;

                // A worker takes the next page of the queue until there is none, or until the time or a failure says to stop. It never throws: the others finish the pages they have.
                const work = async (): Promise<void> => {
                    try {
                        while (stoppedFor === undefined) {
                            const item = queue[next];

                            if (item === undefined) {
                                return;
                            }

                            const left = deadline - Date.now() - CLOSE_RESERVE_MS;

                            if (left < MIN_PAGE_MS) {
                                stoppedFor = "deadline";

                                return;
                            }

                            const { entry, index } = item;
                            const place = next;

                            next += 1;
                            started.add(index);

                            const isProbed = dependencies.probes !== false && place < (dependencies.probePages ?? PROBE_PAGES);
                            // The pages after this one are not starved by the probes: each keeps the time a page takes, and `tabs` pages are read in that time.
                            const reserveMs = Math.ceil((queue.length - place - 1) / tabs) * PAGE_RESERVE_MS;

                            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- a worker reads one page after the other, so the load on the site is `tabs` pages at most; the workers are what run side by side
                            results[index] = await scanAddress(browser, entry, left, dependencies, register, { isProbed, reserveMs, shots });
                        }
                    } catch (error) {
                        failure ??= error;
                        stoppedFor ??= "error";
                    }
                };

                // All workers settle before the answer: a page that is still running would otherwise be closed by the cleanup while it could have finished.
                await Promise.all(Array.from({ length: tabs }, work));

                // A browser that cannot be guarded is no browser, as in the consent capture.
                if (failure instanceof GuardUnavailableError) {
                    return undefined;
                }

                return scanned(stoppedFor ?? "error");
            } catch (error) {
                // What was not reached is filled in with the reason; a browser that cannot be guarded is no browser, as in the consent capture.
                return error instanceof GuardUnavailableError ? undefined : scanned("error");
            }
        },
        // Taken before the close: a page that is still running when the time is up must not be written by the close that ends it.
        () => scanned("deadline"),
    );
};

/** The addresses of a batch the scan takes: on the checked site, each once, at most `MAX_GIVEN_PAGES`, in the order given. */
const givenPages = (origin: string, addresses: ReadonlyArray<string>): SelectedPage[] => {
    const site = hostWithoutWwwOfUrl(origin);
    const seen = new Set<string>();
    const picked: SelectedPage[] = [];

    for (const url of addresses) {
        const key = URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) && isOnSite(url, site) ? urlKey(url) : undefined;

        if (key !== undefined && !seen.has(key) && picked.length < MAX_GIVEN_PAGES) {
            seen.add(key);
            picked.push({ role: "rotation", url });
        }
    }

    return picked;
};

/** What a scan says of the accessibility information when it was not looked for: the batch's pages are joined to the scan of the sample, which has the facts. */
const NO_INFORMATION: InformationPageFacts = { authorityNamed: undefined, kind: "none", linkable: 0, linkedFrom: 0, truncated: false, url: undefined };

/**
 * Loads the site, picks the pages and scans them. Never throws for what a site does: a start page that did not load is `load_failed`, a missing
 * browser is `browser_unavailable`, and a page that could not be scanned is part of the scan.
 */
const scanSample = async (origin: string, request: ScanRequest = {}, dependencies: ScanDependencies = {}): Promise<SampleOutcome> => {
    const deadline = Date.now() + (dependencies.budgetMs ?? TOTAL_BUDGET_MS);
    const httpBudget = Math.min(HTTP_BUDGET_MS, deadline - Date.now());
    const http = await (
        dependencies.load ??
        ((site, budgetMs) => loadOverHttp(site, budgetMs, dependencies.policy, dependencies.respectRobots === undefined ? undefined : true))
    )(origin, Math.max(0, httpBudget));
    const selected = selectPages(http);

    // Without the start page every rule would read nothing, and an empty scan reads as a clean one.
    if (selected.length === 0 || startPage(http)?.status !== 200) {
        // A start page that stands guard against automated visits is told apart from one that did not load: it is the page loader's own test (`scan/refusal.ts`).
        return {
            error: "load_failed",
            ok: false,
            ...(incompleteFor(http, ["start"]).some((entry) => entry.reason === "challenge-page") && { reason: "challenge-page" as const }),
        };
    }

    // The pages are picked from the links of the pages that were read, so a page the file closes can be among them even though it was never loaded: it is not opened.
    const isAllowed = dependencies.respectRobots === undefined ? undefined : allowsOfScan(http.robots);
    const openPages = isAllowed === undefined ? selected : selected.filter((entry) => entry.role === "document" || isAllowedUrl(isAllowed, entry.url));
    const scan = await scanSelected(openPages, request, dependencies, deadline);

    if (scan === undefined) {
        return { error: "browser_unavailable", ok: false };
    }

    const read = new Map(scan.pages.map((page) => [page.url, page]));

    return {
        attempted: scan.attempted,
        ok: true,
        scan: {
            axeVersion: AXE_VERSION,
            information: informationPageFacts(http, selected),
            pages: openPages === selected ? scan.pages : selected.map((entry) => read.get(entry.url) ?? notScannedPage(entry.url, entry.role, "page-not-read")),
            rules: ruleMetadata(),
        },
    };
};

/**
 * Scans the addresses the caller names, instead of the page loader and the page selection: nothing is loaded over HTTP and nothing is picked. Only addresses of
 * the checked site count (http or https, with or without `www.`), each once, the first 60, in the order given; any other entry is left out, not scanned. The pages
 * have the role `rotation`. The scan that comes back has no facts about the accessibility information (`kind: "none"`): it is the pages of a batch, to be joined
 * with the scan of the sample, never judged on its own. Never throws for what a site does.
 */
const scanBatch = async (
    origin: string,
    addresses: ReadonlyArray<string>,
    request: ScanRequest = {},
    dependencies: ScanDependencies = {},
): Promise<BatchOutcome> => {
    const deadline = Date.now() + (dependencies.budgetMs ?? TOTAL_BUDGET_MS);
    const given = givenPages(origin, addresses);

    // Nothing to scan is not a clean scan.
    if (given.length === 0) {
        return { error: "no_pages", ok: false };
    }

    // The pages robots.txt does not allow are not loaded, as the page loader leaves them out; they come back as pages that were not read, in their place.
    const isAllowed = await (dependencies.robots ?? (async (site, budgetMs) => readRobots(site, budgetMs, dependencies)))(
        origin,
        Math.max(0, Math.min(HTTP_BUDGET_MS, deadline - Date.now())),
    );
    const allowed = given.filter((entry) => isAllowed(entry.url));
    const batch = allowed.length === 0 ? { attempted: [], pages: [] } : await scanSelected(allowed, request, dependencies, deadline);

    if (batch === undefined) {
        return { error: "browser_unavailable", ok: false };
    }

    const read = new Map(batch.pages.map((page) => [page.url, page]));

    return {
        attempted: batch.attempted,
        ok: true,
        scan: {
            axeVersion: AXE_VERSION,
            information: NO_INFORMATION,
            pages: given.map((entry) => read.get(entry.url) ?? notScannedPage(entry.url, entry.role, "page-not-read")),
            rules: ruleMetadata(),
        },
    };
};

export type { BatchOutcome, SampleOutcome, ScanDependencies, ScanRequest };
export { scanBatch, scanSample, TOTAL_BUDGET_MS };
