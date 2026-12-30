import type { BrowserContext, Page } from "playwright-core";

import type { Register } from "@/lib/site-check/capture/browser-session";
import { CONTEXT_OPTIONS, openBrowser, openGuardedPage, runWithinDeadline } from "@/lib/site-check/capture/browser-session";
import { isBannerShown } from "@/lib/site-check/capture/banner-shown";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { collectPage, collectSignals, collectStorage } from "@/lib/site-check/capture/collect";
import { installFingerprintWatch } from "@/lib/site-check/capture/fingerprint-watch";
import { collectLibraries } from "@/lib/site-check/capture/page-libraries";
import { PAGE_LIBRARIES } from "@/lib/site-check/data/page-libraries";
import { isStateScreenshot } from "@/lib/site-check/capture/state-screenshot";
import { CONSENT_SIGNAL_PATTERN, isConsentSignalName } from "@/lib/site-check/consent/consent-signal";
import type { GuardOptions, RequestGuardOptions } from "@/lib/site-check/capture/guard";
import { createRequestGuard, GuardUnavailableError, isMainDocumentRefusal } from "@/lib/site-check/capture/guard";
import { watchMixedContent } from "@/lib/site-check/capture/mixed-content";
import { registrableSiteOf } from "@/lib/site-check/capture/party";
import { failureOfAction, isBannerMatched, isBannerRequired, isComplete } from "@/lib/site-check/capture/plan";
import { createRequestLog } from "@/lib/site-check/capture/request-log";
import type { BrowserCookie, DocumentFacts } from "@/lib/site-check/capture/snapshot-builder";
import { buildSnapshot } from "@/lib/site-check/capture/snapshot-builder";
import { STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import type { BannerObservation, StateResult } from "@/lib/site-check/capture/state-result";
import { NO_BANNER, notTested } from "@/lib/site-check/capture/state-result";
import { createBannerDriver } from "@/lib/site-check/consent/banner";
import { hostLedger } from "@/lib/site-check/host-ledger";
import { isRateLimit } from "@/lib/site-check/scan/refusal";
import type { BannerDriver } from "@/lib/site-check/consent/driver";
import { isConsentToolLoading } from "@/lib/site-check/consent/tool-hint";
import { KEYWORDS } from "@/lib/site-check/legal/pages";
import type { CapturePhase, ConsentState, PageSnapshot, StateFailure } from "@/lib/site-check/snapshot";
import { counted } from "@/lib/site-check/timeline";

/**
 * Captures one consent state of one site: a fresh browser, a fresh context, one `PageSnapshot` per phase. The whole state
 * stays inside one budget, which a deadline enforces: when it runs out, the browser is closed and the state is reported as
 * not tested. A state never comes back half captured, and never as an empty capture.
 *
 * Phases: `first-load`, then for `reject` and `accept` the click and `after-click`, then a reload and `after-reload`.
 * `none` only looks for the banner; `gpc` sends the Global Privacy Control signal and clicks nothing.
 */

const NAVIGATION_TIMEOUT_MS = 9000;
const SETTLE_MS = 1500;
/** The wait after a load or a reload, before the page is read: banners and the scripts they start appear after a few seconds. */
const LOAD_SETTLE_MS = 4000;
/** Kept back after the last wait for reading the page and closing the browser. */
const READ_RESERVE_MS = 1200;
/** Kept back after the banner's answer for what follows: the settle, the reload, its wait and the second read. */
const AFTER_ANSWER_RESERVE_MS = 9000;
const MIN_ACTION_MS = 2500;
const MAX_ACTION_MS = 10_000;
const MAX_DETECT_MS = 4500;
/** The most extra waits for a banner that a consent tool's script was seen to load and that has not shown; the time that is left also bounds them. */
const MAX_EXTRA_DETECTS = 2;
const MIN_NAVIGATION_MS = 800;
const LATE_READ_MS = 3000;

interface CaptureDependencies extends GuardOptions, RequestGuardOptions {
    /** Total time for the state. Defaults to 27 seconds. */
    budgetMs?: number | undefined;
    /** Makes the banner driver. It is made per state, because its limits are set when it is made. */
    createDriver?: ((limits: { actionTimeoutMs: number; detectTimeoutMs: number }) => BannerDriver) | undefined;
    /** The wait after a load or a reload, before the page is read. Defaults to 4 seconds. */
    loadSettleMs?: number | undefined;
    /** The wait after a click for the page to react. Defaults to 1.5 seconds. */
    settleMs?: number | undefined;
    /** Take one JPEG screenshot of the settled state when the check asked for evidence state screenshots. */
    stateScreenshots?: true | undefined;
    /** Where the browser comes from. Defaults to the endpoint in the environment, or the local browser in development. */
    source?: BrowserSource | undefined;
}

/** Ends a state early with the reason it was not tested. */
class StateStop extends Error {
    public readonly banner: BannerObservation;
    public readonly reason: StateFailure;

    public constructor(reason: StateFailure, banner: BannerObservation = NO_BANNER) {
        super(reason);
        this.banner = banner;
        this.reason = reason;
    }
}

const gpcSignal = (): void => {
    Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { configurable: true, enumerable: true, get: () => true });
};

const LEGAL_WORDS = KEYWORDS.flatMap(([, words]) => words);

interface CdpStack {
    callFrames: { url: string }[];
    parent?: CdpStack;
}

interface CdpInitiator {
    stack?: CdpStack;
    type: string;
    url?: string;
}

/** The script behind a request: the initiator's URL, or the topmost frame of its stack that has one. */
const initiatorOf = (initiator: CdpInitiator): string | undefined => {
    if (initiator.type === "parser") {
        return initiator.url;
    }

    for (let { stack } = initiator; stack; stack = stack.parent) {
        const frame = stack.callFrames.find((callFrame) => callFrame.url !== "");

        if (frame) {
            return frame.url;
        }
    }

    return undefined;
};

/** One page in a fresh context with the guards installed, and what is needed to load and read it. */
interface Session {
    log: ReturnType<typeof createRequestLog>;
    /** Loads or reloads the page within the time that is left. A refused or failed load stops the state. */
    navigate: (go: (timeout: number) => Promise<unknown>) => Promise<void>;
    page: Page;
    remaining: () => number;
    /** Waits for the page to react to what it just did, or for `ms` when given. False when the time that was left cut the wait short. */
    settle: (ms?: number) => Promise<boolean>;
    /**
     * Judges the addresses of the responses so far and ends the state when what the page shows is not the site's: its own document, loaded by a click or by the page itself,
     * was refused because the site's robots.txt closes it (the browser then shows its own error page), or the page was reached through an address that is not public. It also ends
     * the state, as `truncated`, once the guard refused a host only for having reached its limit: what the page loaded from the hosts after it is missing.
     */
    verify: () => Promise<void>;
    snapshot: (phase: CapturePhase) => Promise<PageSnapshot>;
}

const openSession = async (origin: string, state: ConsentState, dependencies: CaptureDependencies, deadline: number, register: Register): Promise<Session> => {
    const remaining = (): number => deadline - Date.now();
    const settleMs = dependencies.settleMs ?? SETTLE_MS;
    let site = registrableSiteOf(origin);
    const log = createRequestLog(site);
    let isClosedBySite = false;
    // A page that asked for more hosts than the guard looks up (`MAX_HOSTS_PER_GUARD`) had requests refused for that and nothing else: they are logged as aborted, which the rules leave out, so a state
    // that hit the limit is not told as clean, whatever it loaded afterwards.
    let isHostLimited = false;
    const check = createRequestGuard({
        allow: dependencies.allow,
        maxHosts: dependencies.maxHosts,
        onHostLimit: () => {
            isHostLimited = true;
            dependencies.onHostLimit?.();
        },
        policy: dependencies.policy,
        resolve: dependencies.resolve,
    });
    const browser = await openBrowser(dependencies.source ?? createBrowserSource());

    if (browser === undefined) {
        throw new StateStop("browser-unavailable");
    }

    register(browser);

    // No user agent is set: the browser's own is the one a visitor would send, and a mismatched one gets a challenge page.
    const context: BrowserContext = await browser.newContext({
        ...CONTEXT_OPTIONS,
        ...(state === "gpc" && { extraHTTPHeaders: { "Sec-GPC": "1" } }),
        locale: "de-DE",
    });

    register(context);

    await context.addInitScript(installFingerprintWatch);

    if (state === "gpc") {
        await context.addInitScript(gpcSignal);
    }

    // A browser that does not allow the protocol controls cannot be guarded, so no site is loaded in it.
    const { cdp, mainDocument, page, peerRefusal, resetMainDocument } = await (async () => {
        try {
            return await openGuardedPage(
                context,
                check,
                {
                    onRefused: (refused, request) => {
                        // A document the site's robots.txt closes is a page the check did not read, which is not the same as an address the guard refused.
                        if (refused.isClosedBySite === true && isMainDocumentRefusal(refused)) {
                            isClosedBySite = true;
                        }

                        log.refuse(refused, request);
                    },
                    onSeen: (request) => {
                        log.see(request);
                    },
                },
                {
                    isDocumentAllowed: dependencies.isDocumentAllowed,
                    refuseFrames: dependencies.refuseFrames,
                    withoutScriptLayer: dependencies.withoutScriptLayer,
                },
            );
        } catch (error) {
            throw error instanceof GuardUnavailableError ? new StateStop("browser-unavailable") : error;
        }
    })();

    context.on("request", (request) => {
        log.see(request);
    });
    context.on("requestfailed", (request) => {
        log.abort(request);
    });
    context.on("response", (response) => {
        log.setStatus(response.request(), response.status());
    });

    cdp.on("Network.requestWillBeSent", (event: { initiator: CdpInitiator; request: { url: string }; type?: string }) => {
        const from = event.type === "Script" ? initiatorOf(event.initiator) : undefined;

        if (from !== undefined) {
            log.initiator(event.request.url, from);
        }
    });
    await cdp.send("Network.enable");

    const mixed = await watchMixedContent(cdp);

    const hasDocument = (): boolean => mainDocument() !== undefined;

    /**
     * Why the site is not asked again: it asked to be left alone (its main document answered 429, or 503 with `Retry-After`, here or in another step of the
     * check), or the page sends the browser round in a circle and the guard held the loads back (`host-ledger.ts`). Told to the ledger, so no step after this one asks.
     */
    const stoppedFor = (): StateFailure | undefined => {
        const ledger = hostLedger();
        const response = mainDocument();

        if (response !== undefined && isRateLimit({ headers: response.headers(), status: response.status() })) {
            ledger?.stop(origin, "rate-limited");
        }

        return ledger?.browserStopped(origin);
    };

    const navigate: Session["navigate"] = async (go) => {
        const timeout = Math.min(NAVIGATION_TIMEOUT_MS, remaining() - READ_RESERVE_MS - settleMs);

        if (timeout < MIN_NAVIGATION_MS) {
            throw new StateStop("deadline");
        }

        resetMainDocument();
        log.resetRefusals();
        isClosedBySite = false;

        let failure: unknown;

        try {
            await go(timeout);
        } catch (error) {
            failure = error;
        }

        // A page reached through an address that is not public is not read, whatever it showed: the same answer as an address the guard refused.
        const peer = await peerRefusal();

        if (peer !== undefined) {
            throw new StateStop(peer);
        }

        if (isHostLimited) {
            throw new StateStop("truncated");
        }

        if (failure !== undefined) {
            const error = failure;

            if (log.hasRefusedDocument()) {
                throw new StateStop(isClosedBySite ? "page-not-read" : "blocked");
            }

            const stopped = stoppedFor();

            if (stopped !== undefined) {
                throw new StateStop(stopped);
            }

            const isTimeout = error instanceof Error && error.name === "TimeoutError";

            // The load event did not come in time; what the page showed so far is still a page.
            if (!isTimeout || !hasDocument()) {
                throw new StateStop(isTimeout ? "timeout" : "error");
            }
        }

        const stopped = stoppedFor();

        if (stopped !== undefined) {
            throw new StateStop(stopped);
        }
    };

    const verify = async (): Promise<void> => {
        const peer = await peerRefusal();

        // A click that led the page to an address the site's robots.txt closes: what the page shows now is the browser's own error page, not a page of the site.
        if (isClosedBySite) {
            throw new StateStop("page-not-read");
        }

        // A click or a script that took the page to a host answered from a non-public address: what it shows now is not used.
        if (peer !== undefined) {
            throw new StateStop(peer);
        }

        if (isHostLimited) {
            throw new StateStop("truncated");
        }
    };

    const settle = async (ms: number = settleMs): Promise<boolean> => {
        const wait = Math.min(ms, remaining() - READ_RESERVE_MS);

        if (wait > 0) {
            await page.waitForTimeout(wait);
        }

        if (wait < ms) {
            counted(`wait-cut:${state}`);
        }

        await verify();

        // A page that loads itself again and again, or another step the site turned away, ends this state here.
        const stopped = stoppedFor();

        if (stopped !== undefined) {
            throw new StateStop(stopped);
        }

        return wait >= ms;
    };

    const documentFacts = async (): Promise<DocumentFacts> => {
        const response = mainDocument();

        if (response === undefined) {
            return { headers: {}, setCookie: [], status: 0 };
        }

        const headers: Record<string, string> = {};
        const cookieLines: string[] = [];
        let received: { name: string; value: string }[] = [];

        try {
            received = await response.headersArray();
        } catch {
            // The response is gone with its page; the status is still known.
        }

        for (const { name, value } of received) {
            const key = name.toLowerCase();

            if (key === "set-cookie") {
                cookieLines.push(value);
            } else {
                headers[key] = headers[key] === undefined ? value : `${headers[key]}, ${value}`;
            }
        }

        return { headers, setCookie: cookieLines, status: response.status() };
    };

    /** Reads once more after a wait when the page navigated while it was read, as a banner that reloads the page does. */
    const readTwice = async <T>(read: () => Promise<T>): Promise<T> => {
        try {
            return await read();
        } catch {
            try {
                await page.waitForLoadState("load", { timeout: LATE_READ_MS });
            } catch {
                // Read again anyway; a page that never settles fails the read.
            }

            return read();
        }
    };

    const snapshot: Session["snapshot"] = async (phase) => {
        await verify();

        // The address asked for may redirect to another site: what that site loads from itself is first party, not third.
        if (phase === "first-load" && URL.canParse(page.url()) && page.url().startsWith("http")) {
            site = registrableSiteOf(page.url());
            log.setSite(site);
        }

        // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the reads run in order on one page, so each sees the state the last one left
        const facts = await readTwice(() => page.evaluate(collectPage, { keywords: LEGAL_WORDS }));
        // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the reads run in order on one page, so each sees the state the last one left
        const storage = await readTwice(() => page.evaluate(collectStorage));
        // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the reads run in order on one page, so each sees the state the last one left
        const html = await readTwice(() => page.content());
        // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the reads run in order on one page, so each sees the state the last one left
        const cookies: BrowserCookie[] = await context.cookies();
        // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the reads run in order on one page, so each sees the state the last one left
        const rawSignals = await readTwice(() => page.evaluate(collectSignals, { consentSignalPattern: CONSENT_SIGNAL_PATTERN }));
        // Only the first load, as for the mixed content below: the rule that reads it judges the page as it opens.
        // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the reads run in order on one page, so each sees the state the last one left
        const libraries = phase === "first-load" ? await readTwice(() => page.evaluate(collectLibraries, PAGE_LIBRARIES)) : undefined;
        const cookieStrings = cookies
            .filter((cookie) => isConsentSignalName(cookie.name))
            .map((cookie) => ({ name: cookie.name.slice(0, 200), source: "cookie" as const, value: cookie.value.slice(0, 4096) }));
        const byKey = new Map<string, (typeof rawSignals.tcStrings)[number]>();

        for (const entry of [...rawSignals.tcStrings, ...cookieStrings]) {
            const key = `${entry.name}\u0000${entry.value}`;

            if (!byKey.has(key)) {
                byKey.set(key, entry);
            }
        }

        const signals = { ...rawSignals, tcStrings: [...byKey.values()].slice(0, 12) };

        // What the page did while it was read (a script took it to another host, a late response came) is judged before the reads are used.
        await verify();

        const built = buildSnapshot({
            cookies,
            document: await documentFacts(),
            facts,
            html,
            phase,
            requests: log.forPhase(phase),
            signals,
            site,
            state,
            storage,
            url: page.url(),
        });

        // Only the first load: what the page loads over HTTP shows there, before any click changes it.
        return phase === "first-load" ? { ...built, libraries, mixedContent: mixed.items() } : built;
    };

    return { log, navigate, page, remaining, settle, snapshot, verify };
};

/** What looking for the banner gave: what was found out about it, and the driver that looked, which is bound to the page and used again after the reload. */
interface BannerAnswer {
    banner: BannerObservation;
    driver: BannerDriver;
}

/** Looks for the banner and, for a click state, presses its button. */
const answerBanner = async (session: Session, state: ConsentState, dependencies: CaptureDependencies): Promise<BannerAnswer> => {
    const left = session.remaining();
    const detectTimeoutMs = Math.min(MAX_DETECT_MS, Math.max(1000, left / 4));
    const actionTimeoutMs = Math.min(MAX_ACTION_MS, left - detectTimeoutMs - AFTER_ANSWER_RESERVE_MS);

    if (isBannerRequired(state) && actionTimeoutMs < MIN_ACTION_MS) {
        throw new StateStop("deadline");
    }

    const driver = (dependencies.createDriver ?? createBannerDriver)({ actionTimeoutMs: Math.max(actionTimeoutMs, MIN_ACTION_MS), detectTimeoutMs });
    let detection = await driver.detect(session.page);

    // A consent tool's script is on the page but its banner has not shown: it can come later than the first wait. Wait again, for as long
    // as the click, the reload and the second read still fit in the time that is left. A page with no such script gets no longer wait.
    for (
        let round = 0;
        round < MAX_EXTRA_DETECTS &&
        detection.reason === undefined &&
        !(detection.recognised && detection.visible) &&
        isConsentToolLoading(session.log.forPhase("first-load")) &&
        session.remaining() > (isBannerRequired(state) ? MIN_ACTION_MS : 0) + AFTER_ANSWER_RESERVE_MS + detectTimeoutMs;
        round += 1
    ) {
        // eslint-disable-next-line no-await-in-loop -- one wait after the other: the banner is looked for again only when the last look found none
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one wait after the other, as above
        detection = await driver.detect(session.page);
    }

    const found: BannerObservation = { isRecognised: detection.recognised, tool: detection.tool };

    if (!isBannerRequired(state)) {
        return { banner: found, driver };
    }

    if (!detection.recognised || !detection.visible) {
        throw new StateStop("banner-not-recognised", found);
    }

    session.log.setPhase("after-click");

    const action = await (state === "reject" ? driver.reject(session.page) : driver.accept(session.page));
    const answered: BannerObservation = { clicks: action.clicks, isRecognised: isBannerMatched(action.reason), tool: detection.tool };

    // The click may have taken the page to an address robots.txt closes, or to a host answered from an address that is not public, which also makes the driver's own checks fail: the page was not read, the banner was not at fault.
    await session.verify();

    if (!action.done) {
        throw new StateStop(failureOfAction(action.reason), answered);
    }

    return { banner: answered, driver };
};

/** What the first load showed and what the banner's answer made of it: what the follow-ups to a banner that was late decide on. */
interface LateBannerFacts {
    banner: BannerObservation;
    /** The driver that looked for the banner, bound to the page; `undefined` when no banner was looked for (`gpc`). */
    driver?: BannerDriver | undefined;
    first: PageSnapshot;
}

/**
 * The first read of `none`. The rules read the banner's buttons and switches from it. A banner the driver found only after the wait (it waits for
 * one) is read again, in place of the first read, unless that would take the time the reload needs, and the read is marked late (`isBannerLate`): the `gpc`
 * state does not wait, so its first read cannot be compared with this one for the banner. The first read stands in every other case.
 */
const lateBannerRead = async (session: Session, state: ConsentState, { banner, first }: LateBannerFacts): Promise<PageSnapshot> =>
    state === "none" && banner.isRecognised && !isBannerShown(first) && session.remaining() > AFTER_ANSWER_RESERVE_MS
        ? { ...(await session.snapshot("first-load")), isBannerLate: true }
        : first;

/**
 * The read after the reload. The rule for a banner that comes back after a reject reads it. A banner that was late on the first load can be late
 * here too, so it is looked for again, with the driver's own wait. A page whose reject worked has no banner, and that costs the wait,
 * only on a site whose banner was late. When too little time is left for that wait, the read is marked: it cannot say the banner
 * stayed away, and the rule reports that it could not check. The same holds when a slow reload left less than the full wait
 * before the read: a banner that shows after a few seconds had no time to come back, and a banner that is on the page in
 * so early a read may be one the page's script would have closed a moment later, so that read says neither that the banner
 * came back nor that it stayed away. A banner in a read after a cut wait is marked as well, and the rule does not report it.
 */
const lateBannerAfterReload = async (
    session: Session,
    state: ConsentState,
    { banner, driver, first }: LateBannerFacts,
    reloaded: PageSnapshot,
    isReloadSettled: boolean,
): Promise<PageSnapshot> => {
    if (state !== "reject") {
        return reloaded;
    }

    const cutShort = (read: PageSnapshot): PageSnapshot => (isReloadSettled ? read : { ...read, isBannerSearchSkipped: true });

    if (isBannerShown(reloaded)) {
        return cutShort(reloaded);
    }

    const lateDriver = banner.isRecognised && !isBannerShown(first) ? driver : undefined;

    if (lateDriver !== undefined && session.remaining() > MAX_DETECT_MS + READ_RESERVE_MS) {
        const detection = await lateDriver.detect(session.page);

        return detection.recognised && detection.visible ? cutShort(await session.snapshot("after-reload")) : reloaded;
    }

    return lateDriver !== undefined || !isReloadSettled ? { ...reloaded, isBannerSearchSkipped: true } : reloaded;
};

const run = async (origin: string, state: ConsentState, dependencies: CaptureDependencies, deadline: number, register: Register): Promise<StateResult> => {
    if (!URL.canParse(origin)) {
        throw new StateStop("error");
    }

    const session = await openSession(origin, state, dependencies, deadline, register);
    const snapshots: PageSnapshot[] = [];

    session.log.setPhase("first-load");
    await session.navigate((timeout) => session.page.goto(origin, { timeout, waitUntil: "load" }));
    await session.settle(dependencies.loadSettleMs ?? LOAD_SETTLE_MS);

    const first = await session.snapshot("first-load");

    // A challenge page says nothing about the site: report the state as not tested rather than as a site with no banner.
    if (first.challengePage) {
        throw new StateStop("challenge-page");
    }

    snapshots.push(first);

    let banner = NO_BANNER;
    let driver: BannerDriver | undefined;

    // `gpc` clicks nothing and does not look for a banner; the page's own facts say whether one covers it.
    if (state !== "gpc") {
        ({ banner, driver } = await answerBanner(session, state, dependencies));

        snapshots[0] = await lateBannerRead(session, state, { banner, first });

        if (isBannerRequired(state)) {
            await session.settle();
            snapshots.push(await session.snapshot("after-click"));
        }
    }

    session.log.setPhase("after-reload");
    await session.navigate((timeout) => session.page.reload({ timeout, waitUntil: "load" }));
    const isReloadSettled = await session.settle(dependencies.loadSettleMs ?? LOAD_SETTLE_MS);

    snapshots.push(await lateBannerAfterReload(session, state, { banner, driver, first }, await session.snapshot("after-reload"), isReloadSettled));

    if (!isComplete(state, snapshots)) {
        throw new StateStop("error", banner);
    }

    // What the page did while the banner was looked for again, or after the last read, is judged before the requests of the state are taken: a page that was reached through an address that is not public is not used.
    await session.verify();

    let screenshot: string | undefined;

    if (dependencies.stateScreenshots === true && session.remaining() > 1200) {
        try {
            const bytes = await session.page.screenshot({ quality: 60, timeout: Math.max(300, Math.min(1000, session.remaining() - 800)), type: "jpeg" });

            if (isStateScreenshot(bytes)) {
                screenshot = bytes.toString("base64");
            }
        } catch {
            // A picture that cannot be taken leaves the state without one; the state itself is still captured.
        }
    }

    // A request made while the banner was looked for belongs to its phase, so the requests are read when the state is over.
    const complete = snapshots.map((snapshot) => {
        return { ...snapshot, requests: session.log.forPhase(snapshot.phase) };
    });

    return { banner, capture: { snapshots: complete, state, status: "captured" }, ...(screenshot !== undefined && { screenshot }) };
};

/**
 * Captures one consent state. Never throws: whatever goes wrong comes back as a state that was not tested, with the reason.
 * The result carries the banner facts next to the capture, so a caller that runs one state per request can merge them
 * with `mergeBannerFacts` (capture/state-result.ts).
 */
const captureState = async (origin: string, state: ConsentState, dependencies: CaptureDependencies = {}): Promise<StateResult> => {
    const deadline = Date.now() + (dependencies.budgetMs ?? STATE_BUDGET_MS);

    return runWithinDeadline(
        deadline - Date.now(),
        async (register) => {
            try {
                return await run(origin, state, dependencies, deadline, register);
            } catch (error) {
                return error instanceof StateStop ? notTested(state, error.reason, error.banner) : notTested(state, "error");
            }
        },
        () => notTested(state, "deadline"),
    );
};

export type { CaptureDependencies as CaptureDeps };
export { captureState, STATE_BUDGET_MS };
