import { randomBytes } from "node:crypto";

import type { Browser, BrowserContext, BrowserContextOptions, CDPSession } from "playwright-core";

import type { Register } from "@/lib/site-check/capture/browser-session";
import { challengeFacts, closeAll, CONTEXT_OPTIONS, guardedPage, loadDocument, withPageVerdict } from "@/lib/site-check/capture/browser-session";
import { isChallengePage } from "@/lib/site-check/capture/challenge";
import type { RequestGuard } from "@/lib/site-check/capture/guard";
import { GuardUnavailableError } from "@/lib/site-check/capture/guard";
import { isOnOtherSite } from "@/lib/site-check/capture/party";
import type { NotRunReason } from "@/lib/site-check/http-types";
import isBrokenStatus from "@/lib/site-check/links/broken-status";
import { observerProgram, readoutProgram } from "@/lib/site-check/performance/in-page";
import type { FetchedFile } from "@/lib/site-check/performance/metrics";
import { metricsFrom } from "@/lib/site-check/performance/metrics";
import type { ByteKind, PerformancePage, PerformancePageRole } from "@/lib/site-check/performance/types";

/**
 * Measures how one page loads, in a context of its own set to what most visitors of a small business site have: a phone
 * (412 x 823 at a pixel ratio of 1.75, a mobile user agent), a slow 4G line (1.6 Mbit/s down, 750 kbit/s up, 150 ms latency)
 * and a processor four times slower than the machine's. The page is loaded once, with an empty cache, and read after the
 * network has been quiet for two seconds, or after 30 seconds at the latest.
 *
 * A browser that cannot be set to these conditions measures nothing: the numbers of an unthrottled load would be read as
 * those of a phone. The page is hostile input; `metrics.ts` reads its answer field by field.
 */

/** The start page's address without query and fragment: it names the finding, and a changing query would rename it each run. */
const withoutQuery = (address: string): string => {
    try {
        const url = new URL(address);

        url.search = "";
        url.hash = "";

        return url.href;
    } catch {
        return address;
    }
};

const PHONE = { deviceScaleFactor: 1.75, hasTouch: true, isMobile: true, viewport: { height: 823, width: 412 } } as const satisfies BrowserContextOptions;
/** 1.6 Mbit/s down and 750 kbit/s up, in bytes per second as the browser protocol takes them. */
const SLOW_4G = { downloadThroughput: 200_000, latency: 150, offline: false, uploadThroughput: 93_750 } as const;
const CPU_SLOWDOWN = 4;
/** The network counts as quiet when nothing has started or arrived for this long. */
const QUIET_MS = 2000;
/** The longest one page may take from the start of its navigation until it is read. */
const PAGE_LIMIT_MS = 30_000;
const POLL_MS = 100;
/** Kept for reading the page and closing its context. */
const READOUT_MS = 3000;

/** The browser could not be set to the phone conditions. */
class ThrottleUnavailableError extends Error {
    public constructor() {
        super("throttle-unavailable");
        this.name = "ThrottleUnavailableError";
    }
}

interface Throttle {
    cpuSlowdown: number;
    network: { downloadThroughput: number; latency: number; offline: boolean; uploadThroughput: number };
}

interface PageDependencies {
    /** Asks whether the check may read a document the browser requests, its redirect hops included (a check that follows the site's robots.txt). Without it every document the guard lets through is read. */
    isDocumentAllowed?: ((url: string) => Promise<boolean>) | undefined;
    /** How many hosts the run's guard has refused for being past its limit so far; the difference over one page says that the page was not read in full. */
    hostLimitHits?: (() => number) | undefined;
    /** For tests: the conditions to apply, so a test can run quickly. Defaults to the phone on slow 4G. */
    throttle?: Throttle | undefined;
}

const KINDS: Record<string, ByteKind> = { Document: "document", Font: "font", Image: "image", Script: "script", Stylesheet: "style" };

/** What the browser counted on the wire while the page loaded: files by kind, requests, and when the line was last busy. */
interface Wire {
    /** The images whose address answered 404, 410 or a server error, by the address the page asked for. */
    failedImages: Map<string, number>;
    files: FetchedFile[];
    /** True when a request or a file was left unrecorded because the page made more than `MAX_WIRE_ENTRIES` of them: its bytes and files are then incomplete. */
    isTruncated: boolean;
    lastActivity: number;
    requests: number;
}

/**
 * The most requests in flight and the most finished files one page may have recorded. The biggest real pages make a few hundred requests; a page that
 * makes more than this is counted on, but what it fetched past the limit is not kept, so a page cannot grow the check's memory without bound.
 */
const MAX_WIRE_ENTRIES = 2000;

/** What the browser reports for a request the guard aborted with `blockedbyclient`, with or without a suffix. Nothing else in a context without extensions ends this way. */
const REFUSED_BY_GUARD = "net::ERR_BLOCKED_BY_CLIENT";

/** Counts the page's network traffic from the protocol events: the size is what was transferred, the kind is the one the browser gave the response. */
const watchWire = (cdp: CDPSession): Wire => {
    const wire: Wire = { failedImages: new Map(), files: [], isTruncated: false, lastActivity: Date.now(), requests: 0 };
    /** `asked` is the address the page has in its markup: a redirect keeps the request and changes `url`. */
    const open = new Map<string, { asked: string; kind: ByteKind; url: string }>();

    cdp.on("Network.requestWillBeSent", (event) => {
        wire.lastActivity = Date.now();

        if (!event.request.url.startsWith("data:")) {
            wire.requests += 1;

            if (open.size < MAX_WIRE_ENTRIES || open.has(event.requestId)) {
                open.set(event.requestId, {
                    asked: open.get(event.requestId)?.asked ?? event.request.url,
                    kind: KINDS[event.type ?? ""] ?? "other",
                    url: event.request.url,
                });
            } else {
                wire.isTruncated = true;
            }
        }
    });
    cdp.on("Network.responseReceived", (event) => {
        const known = open.get(event.requestId);

        if (known !== undefined) {
            known.kind = KINDS[event.type] ?? known.kind;

            if (known.kind === "image" && isBrokenStatus(event.response.status) && wire.failedImages.size < MAX_WIRE_ENTRIES) {
                wire.failedImages.set(known.asked, event.response.status);
            }
        }
    });
    cdp.on("Network.dataReceived", () => {
        wire.lastActivity = Date.now();
    });
    cdp.on("Network.loadingFinished", (event) => {
        wire.lastActivity = Date.now();

        const known = open.get(event.requestId);

        if (known !== undefined) {
            if (wire.files.length < MAX_WIRE_ENTRIES) {
                wire.files.push({ bytes: Math.max(0, event.encodedDataLength), kind: known.kind, url: known.url });
            } else {
                wire.isTruncated = true;
            }

            open.delete(event.requestId);
        }
    });
    cdp.on("Network.loadingFailed", (event) => {
        // The guard refuses a request after the browser announced it: it never went out, so it is not one the page made.
        if (open.delete(event.requestId) && event.errorText.startsWith(REFUSED_BY_GUARD)) {
            wire.requests -= 1;
        }
    });

    return wire;
};

const DIGITS = /^\d+$/;
const PHONE_THROTTLE: Throttle = { cpuSlowdown: CPU_SLOWDOWN, network: SLOW_4G };

/** A mobile user agent of the browser's own version, so the page is served to a phone and a challenge page is not provoked by a stale version. */
const mobileUserAgent = (browser: Browser): string => {
    const major = browser.version().split(".", 1)[0] ?? "";

    return `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${DIGITS.test(major) ? major : "120"}.0.0.0 Mobile Safari/537.36`;
};

/** Sets the conditions on the page's protocol session. Any refusal means the page is not measured. */
const applyThrottle = async (cdp: CDPSession, throttle: Throttle): Promise<void> => {
    try {
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", throttle.network);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle.cpuSlowdown });
    } catch {
        throw new ThrottleUnavailableError();
    }
};

const sleep = async (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, Math.max(0, ms));
    });

/** Waits until the network has been quiet for `QUIET_MS`, or until `until`. True when it got quiet. */
const waitForQuiet = async (wire: Wire, until: number): Promise<boolean> => {
    while (Date.now() < until) {
        if (Date.now() - wire.lastActivity >= QUIET_MS) {
            return true;
        }

        // eslint-disable-next-line no-await-in-loop -- polling the tally, one step at a time
        await sleep(POLL_MS);
    }

    return false;
};

interface Measured {
    /** The address the browser ended on, for the pages that follow. */
    landedUrl: string | undefined;
    page: PerformancePage;
}

/**
 * Loads one address and measures it. A new context per address, closed when the address is done, so each load starts with
 * an empty cache and the cookies of no earlier page. `left` is the time the run has for this page, closing included.
 */
const measurePage = async (
    browser: Browser,
    check: RequestGuard,
    target: { role: PerformancePageRole; url: string },
    left: number,
    register: Register,
    dependencies: PageDependencies = {},
): Promise<Measured> => {
    const { role, url } = target;
    const failed = (reason: NotRunReason): Measured => {
        return { landedUrl: undefined, page: { reason, role, state: "not-measured", url } };
    };
    const budget = left - READOUT_MS;
    // A page cut short by the run's time says so: it is not a slow page, and its numbers were not read.
    const isBudgetBound = budget < PAGE_LIMIT_MS;
    const stopAt = Date.now() + Math.min(PAGE_LIMIT_MS, budget);
    const timedOut = (): Measured => failed(isBudgetBound ? "deadline" : "timeout");
    const key = `p${randomBytes(8).toString("hex")}`;
    const context: BrowserContext = await browser.newContext({ ...CONTEXT_OPTIONS, ...PHONE, userAgent: mobileUserAgent(browser) });

    register(context);

    try {
        await context.addInitScript(observerProgram(key));

        const hostLimitHitsBefore = dependencies.hostLimitHits?.() ?? 0;
        const { frames, guarded, refusal } = await guardedPage(context, check, dependencies.isDocumentAllowed);

        await applyThrottle(guarded.cdp, dependencies.throttle ?? PHONE_THROTTLE);

        const wire = watchWire(guarded.cdp);

        // The page may have gone to another host, to a closed or a refused address, or a late response may have come from a non-public address, since the load was judged: nothing it showed is used then,
        // and the reason is the address, whatever else ended the measurement (a page that left is not `site-differs`).
        return await withPageVerdict(
            guarded,
            refusal,
            async (): Promise<Measured> => {
                // The start page may be an alias that moves to another domain: it is filed under the address it reached, and the judge compares that with the page loader's.
                const loaded = await loadDocument(guarded, refusal, url, stopAt - Date.now(), role === "start");

                if (typeof loaded === "string") {
                    return loaded === "timeout" ? timedOut() : failed(loaded);
                }

                const { page } = guarded;
                // Where the document landed: the start page may have moved to an alias domain, a pinned page was held to its own site by `loadDocument`.
                const landed = role === "start" ? page.url() : url;

                // The load event did not come in time: what is on the page is not a finished load, and its numbers would flatter the page.
                if ((await page.evaluate(() => document.readyState)) !== "complete") {
                    return timedOut();
                }

                // A page that is still loading things when the time is up was read too early to say how it loads.
                const isQuiet = await waitForQuiet(wire, stopAt);

                if (!isQuiet && isBudgetBound) {
                    return failed("deadline");
                }

                // A page that sends the browser to another site while it is measured: the timings and bytes are that site's, and the response read above is no longer the document on screen.
                if (isOnOtherSite(page.url(), landed)) {
                    return failed("site-differs");
                }

                const facts = await page.evaluate(challengeFacts);

                if (
                    isChallengePage({
                        hasMarker: facts.hasMarker,
                        headers: loaded.headers(),
                        status: loaded.status(),
                        textLength: facts.textLength,
                        title: facts.title,
                    })
                ) {
                    return failed("challenge-page");
                }

                const raw = await page.evaluate<unknown>(readoutProgram(key));

                // The same, for a page that left while the facts and the readout were read.
                if (isOnOtherSite(page.url(), landed)) {
                    return failed("site-differs");
                }

                const metrics = metricsFrom(raw, { failedImages: wire.failedImages, files: wire.files, requests: wire.requests });

                // Said, never cut silently: a page that asked for more hosts or made more requests than the check keeps has numbers that are not the whole page.
                const isCapped = wire.isTruncated || (dependencies.hostLimitHits?.() ?? 0) > hostLimitHitsBefore;

                return metrics === undefined
                    ? failed("error")
                    : {
                          landedUrl: page.url(),
                          page: {
                              ...(isCapped && { isCapped }),
                              ...(frames.count > 0 && { frames: { count: frames.count, hosts: [...frames.hosts] } }),
                              metrics,
                              role,
                              state: "measured",
                              url: role === "start" ? withoutQuery(page.url()) : url,
                          },
                      };
            },
            failed,
        );
    } catch (error) {
        // A browser that cannot be guarded or set to the phone conditions cannot measure any page: that is for the whole run to answer.
        if (error instanceof GuardUnavailableError || error instanceof ThrottleUnavailableError) {
            throw error;
        }

        return failed("error");
    } finally {
        await closeAll([context]);
    }
};

export { MAX_WIRE_ENTRIES, measurePage, PAGE_LIMIT_MS, ThrottleUnavailableError, watchWire };
export type { Measured, PageDependencies, Throttle };
