import { openBrowser, runWithinDeadline } from "@/lib/site-check/capture/browser-session";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import type { RequestGuardOptions } from "@/lib/site-check/capture/guard";
import { createRequestGuard, GuardUnavailableError } from "@/lib/site-check/capture/guard";
import type { NotRunReason } from "@/lib/site-check/http-types";
import type { PageDependencies } from "@/lib/site-check/performance/measure-page.server";
import { measurePage, ThrottleUnavailableError } from "@/lib/site-check/performance/measure-page.server";
import type { PerformancePage, PerformancePageRole, PerformanceScan } from "@/lib/site-check/performance/types";
import { MAX_PERFORMANCE_PAGES } from "@/lib/site-check/performance/types";
import { urlKey } from "@/lib/site-check/scan/scan";

/**
 * Measures the start page and the pages the site's owner pinned, one after the other on one browser connection, at most
 * five in all. The whole run stays inside one budget that a deadline enforces: when it runs out the context and the browser
 * are closed, and every page that was not reached is a page that was not measured with the reason, never a missing result.
 * The guard is the one of the consent capture and the accessibility scan, so a link on the checked site cannot lead the
 * browser to the server's own network.
 */

/**
 * What this step may take together at most. A check has two minutes in all (the service gives up on the engine after that).
 * The step runs last of the browser steps, after the consent states and the accessibility scan, and before the HTTP scan, which
 * may need 20 seconds: the engine therefore lowers this budget to what is left (`CHECK_LIMIT_MS` in `engine-server.ts`).
 * The consent states and the scan took about 25 seconds on a fast site. A page takes about 7 to 9 seconds on a phone over slow 4G,
 * so five pages (about 45 seconds) fit, and a slower site may not: the pages not reached are not measured, with the reason
 * `deadline`. The step runs after the accessibility scan, so the two do not compete for the processor.
 */
const TOTAL_BUDGET_MS = 60_000;
/** Kept back for closing the context and the browser. */
const CLOSE_RESERVE_MS = 1500;
/** A page is not started with less time than this: a phone on slow 4G needs a few seconds for any page. */
const MIN_PAGE_MS = 8000;

interface MeasureDependencies extends PageDependencies, RequestGuardOptions {
    /** Total time for the run. Defaults to 60 seconds. */
    budgetMs?: number | undefined;
    /** Where the browser comes from. Defaults to the endpoint in the environment, or the local browser in development. */
    source?: BrowserSource | undefined;
}

type MeasureOutcome = { error: "browser_unavailable"; ok: false } | { ok: true; scan: PerformanceScan };

interface Target {
    role: PerformancePageRole;
    url: string;
}

/** The pinned paths as addresses on the origin the start page ended on, without the start page itself, in order. A path that leaves the site is dropped. */
const pinnedTargets = (origin: string, paths: ReadonlyArray<string>, known: ReadonlySet<string | undefined>): Target[] => {
    const seen = new Set(known);

    return paths
        .filter((path) => path.startsWith("/") && !path.startsWith("//") && URL.canParse(path, origin))
        .map((path) => new URL(path, origin).href)
        .filter((url) => {
            const key = urlKey(url);
            const isNew = new URL(url).origin === origin && !seen.has(key);

            seen.add(key);

            return isNew;
        })
        .map((url): Target => {
            return { role: "pinned", url };
        });
};

const notMeasured = (target: Target, reason: NotRunReason): PerformancePage => {
    return { reason, role: target.role, state: "not-measured", url: target.url };
};

/** The pinned pages that follow the start page, resolved on the origin it landed on, without the start page itself. */
const pinsAfter = (origin: string, pinned: ReadonlyArray<string>, start: Target, landedUrl: string | undefined): Target[] => {
    const landed = new URL(landedUrl ?? origin).origin;

    return pinnedTargets(landed, pinned, new Set([urlKey(landedUrl ?? ""), urlKey(start.url)])).slice(0, MAX_PERFORMANCE_PAGES - 1);
};

/**
 * The pages of the plan, measured in order. The start page comes first, and the pinned pages are resolved on the origin it
 * landed on. Undefined when there is no browser at all, or none that can be guarded: every page would fail the same way.
 */
const measureAll = async (
    origin: string,
    pinned: ReadonlyArray<string>,
    dependencies: MeasureDependencies,
    deadline: number,
): Promise<PerformanceScan | undefined> => {
    const plan: Target[] = [{ role: "start", url: `${origin}/` }];
    const results = new Map<string, PerformancePage>();
    /** What was not reached is filled in with the reason, as it stands at this moment. */
    const scanWith = (reason: NotRunReason, notRun?: NotRunReason): PerformanceScan => {
        return { notRun, pages: plan.map((target) => results.get(target.url) ?? notMeasured(target, reason)) };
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

                let hostLimitHits = 0;
                const check = createRequestGuard({
                    allow: dependencies.allow,
                    maxHosts: dependencies.maxHosts,
                    onHostLimit: () => {
                        hostLimitHits += 1;
                    },
                    policy: dependencies.policy,
                    resolve: dependencies.resolve,
                });
                const pageDependencies: PageDependencies = { ...dependencies, hostLimitHits: () => hostLimitHits };

                for (let index = 0; index < plan.length; index += 1) {
                    const target = plan[index];
                    const left = deadline - Date.now() - CLOSE_RESERVE_MS;

                    if (target === undefined || left < MIN_PAGE_MS) {
                        return scanWith("deadline");
                    }

                    // eslint-disable-next-line no-await-in-loop -- one page after the other, so the load on the site stays small and the numbers do not compete
                    const measured = await measurePage(browser, check, target, left, register, pageDependencies);

                    results.set(target.url, measured.page);

                    if (index === 0) {
                        const pins = pinsAfter(origin, pinned, target, measured.landedUrl);

                        plan.push(...pins);

                        // Without the start page the pinned pages would only wait for the same answer.
                        if (measured.page.state === "not-measured") {
                            return scanWith("start-page");
                        }
                    }
                }

                return scanWith("error");
            } catch (error) {
                if (error instanceof ThrottleUnavailableError) {
                    return scanWith("not-throttled", "not-throttled");
                }

                // What was not reached is filled in with the reason; a browser that cannot be guarded is no browser, as in the consent capture.
                return error instanceof GuardUnavailableError ? undefined : scanWith("error");
            }
        },
        // Taken before the close: a page that is still running when the time is up must not be written by the close that ends it.
        () => scanWith("deadline"),
    );
};

/**
 * Measures the start page and the pinned pages. Never throws for what a site does: a page that did not load is a page that
 * was not measured with its reason, a missing browser is `browser_unavailable`.
 */
const measurePerformance = async (origin: string, pinned: ReadonlyArray<string> = [], dependencies: MeasureDependencies = {}): Promise<MeasureOutcome> => {
    const deadline = Date.now() + (dependencies.budgetMs ?? TOTAL_BUDGET_MS);
    const scan = await measureAll(origin, pinned, dependencies, deadline);

    return scan === undefined ? { error: "browser_unavailable", ok: false } : { ok: true, scan };
};

export type { MeasureDependencies, MeasureOutcome };
export { measurePerformance, pinnedTargets, TOTAL_BUDGET_MS };
