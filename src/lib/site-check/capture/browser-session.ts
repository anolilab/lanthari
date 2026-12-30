import { AsyncResource } from "node:async_hooks";

import type { Browser, BrowserContext, BrowserContextOptions, CDPSession, Page, Response } from "playwright-core";

import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import type { PinRefusal } from "@/lib/site-check/capture/pinning";
import { isPinningAsked, onPinRefused, pinKeyOf, pinKeyOfUrl, pinnedPortOf } from "@/lib/site-check/capture/pinning";
import { BrowserUnavailableError } from "@/lib/site-check/capture/browser-source";
import type { GuardHooks, GuardOptions, RequestGuard } from "@/lib/site-check/capture/guard";
import { GuardUnavailableError, guardContext, guardHops, isMainDocumentRefusal } from "@/lib/site-check/capture/guard";
import { isChallengePage } from "@/lib/site-check/capture/challenge";
import { checkHeaderGrant } from "@/lib/site-check/check-header";
import { isOnOtherSite } from "@/lib/site-check/capture/party";
import { hostLedger } from "@/lib/site-check/host-ledger";
import type { NotRunReason } from "@/lib/site-check/http-types";
import type { PerformanceFrames } from "@/lib/site-check/performance/types";
import { isRateLimit } from "@/lib/site-check/scan/refusal";
import { counted, measured } from "@/lib/site-check/timeline";

/**
 * What every browser run of the site check does the same way: open the browser, keep a deadline over the whole run, close
 * whatever was opened, and put both guards on a page before it navigates. The consent capture and the accessibility scan
 * differ in what they do with the page, not in how they set it up.
 */

/** What is opened, so it can be closed whatever happens. */
interface Closable {
    close: () => Promise<void>;
}

/** Hands something the run opened to the deadline, which closes it at the latest when the run ends. */
type Register = (item: Closable) => void;

/** The context options every run shares: no downloads, no service workers, one viewport. No user agent: the browser's own is the one a visitor sends. */
const CONTEXT_OPTIONS = { acceptDownloads: false, serviceWorkers: "block", viewport: { height: 800, width: 1280 } } as const satisfies BrowserContextOptions;

/** Closes in the reverse order of opening, so a context closes before its browser. One that is already gone is skipped. */
const closeAll = async (opened: ReadonlyArray<Closable>): Promise<void> => {
    for (let index = opened.length - 1; index >= 0; index -= 1) {
        try {
            // eslint-disable-next-line no-await-in-loop -- the context closes before its browser
            await opened[index]?.close();
        } catch {
            // Already gone with the browser.
        }
    }
};

/** The browser, or undefined when there is none. Any other failure is thrown. */
const openBrowser = async (source: BrowserSource): Promise<Browser | undefined> => {
    try {
        return await measured("browser-launch", async () => source.open());
    } catch (error) {
        if (error instanceof BrowserUnavailableError) {
            return undefined;
        }

        throw error;
    }
};

/**
 * Runs `work` and gives up on it when `budgetMs` has passed: the answer is then what `onExpire` returns, taken at that
 * moment, before anything is closed. Whatever `work` registered is closed when the run ends, and whatever it registers
 * after that is closed at once, so nothing is left running. Closing ends what `work` is still doing; `work` must catch its
 * own failures, as this does not hide one.
 */
const runWithinDeadline = async <T>(budgetMs: number, work: (register: Register) => Promise<T>, onExpire: () => T): Promise<T> => {
    const opened: Closable[] = [];
    let isClosed = false;
    const register: Register = (item) => {
        if (isClosed) {
            void closeAll([item]);
        } else {
            opened.push(item);
        }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<T>((resolve) => {
        timer = setTimeout(
            () => {
                resolve(onExpire());
            },
            Math.max(0, budgetMs),
        );
    });

    try {
        return await Promise.race([work(register), expired]);
    } finally {
        clearTimeout(timer);
        isClosed = true;
        await measured("browser-close", async () => closeAll(opened));
    }
};

/** The most main-frame document addresses (the page and the hops of its redirects) one page remembers for telling a refusal of the proxy from a failed load. */
const MAX_PIN_DOCUMENTS = 32;

/** How long a refusal of the proxy is remembered for a document of the page that asks for the same address a moment later (the browser's connection can come before its request is seen). */
const PIN_REFUSAL_MEMORY_MS = 5000;

/** How long a read waits for the answer to "which address did this response come from", which is one round trip to the browser. A page whose answers are still missing after it is not used. */
const PEER_WAIT_MS = 3000;

/**
 * What the check does with the address a response came from (`ENGINE_PEER_CHECK`): `enforce` drops a page that came from a non-public address or whose address
 * could not be learned; `count` judges the same and counts it in the timeline, but uses the page as before; `off` does not ask. Anything else is `count`.
 */
type PeerCheckMode = "count" | "enforce" | "off";

/** The variables a browser reads to find a proxy. Behind one the browser's peer is the proxy, so every page would look as if it came from a non-public address. */
const PROXY_VARIABLES = ["ALL_PROXY", "all_proxy", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"];

const isProxied = (env: Readonly<Record<string, string | undefined>>): boolean => PROXY_VARIABLES.some((name) => (env[name] ?? "") !== "");

/**
 * How this combines with the pinning proxy (`ENGINE_PINNED_PROXY`, `pinning.ts`): the two controls are not stacked. With pinning on the proxy refuses an address before the connection
 * is made, and the address a response came from is the proxy's own (measured), so this check is off by design, whatever `ENGINE_PEER_CHECK` says. With pinning off the check is
 * as configured. A proxy variable switches it off the same way, for the same reason.
 */
const peerCheckModeOf = (env: Readonly<Record<string, string | undefined>> = process.env): PeerCheckMode => {
    if (isProxied(env) || isPinningAsked(env)) {
        return "off";
    }

    const value = env.ENGINE_PEER_CHECK?.trim().toLowerCase();

    return value === "enforce" || value === "off" ? value : "count";
};

/**
 * The one line that says which mode is in effect and, when a proxy variable or the pinning proxy has switched the check off, that it did. Never the values of the variables: a proxy address can carry a login.
 * A proxy variable also switches it off when the browser is a remote one (`BROWSER_WS_ENDPOINT`), whose connections do not go through the engine's proxy, so the line says that too; with pinning on a remote browser is not used at all.
 */
const peerCheckNoteOf = (env: Readonly<Record<string, string | undefined>> = process.env): string => {
    const mode = peerCheckModeOf(env);
    const asked = env.ENGINE_PEER_CHECK?.trim().toLowerCase() ?? "";
    const isPinned = isPinningAsked(env);

    if (!isProxied(env) && !isPinned) {
        return `engine peer check: ${mode}`;
    }

    const isRemote = (env.BROWSER_WS_ENDPOINT ?? "").trim() !== "";
    const because = [...(isPinned ? ["the pinning proxy is on"] : []), ...(isProxied(env) ? ["a proxy variable is set"] : [])].join(" and ");
    const remote = isRemote
        ? isPinned
            ? "; the browser is remote, which the pinning proxy cannot pin: browser steps are not tested"
            : "; the browser is remote and its connections do not go through the engine's proxy"
        : "";

    return `engine peer check: off, because ${because}${asked === "" ? "" : ` (ENGINE_PEER_CHECK=${asked} is not applied)`}${remote}`;
};

let isModeNoted = false;

/** Writes the line of `peerCheckNoteOf` once per process, when the first page is opened: the engine's own start-up is not the place of this module. A line that cannot be written is dropped. */
const noteMode = (): void => {
    if (isModeNoted) {
        return;
    }

    isModeNoted = true;

    try {
        process.stdout.write(`${peerCheckNoteOf()}\n`);
    } catch {
        // Logging never changes the answer.
    }
};

/** Why a page was dropped for its address: it was served from one that is not public, or the address could not be learned. */
type PeerReason = Extract<NotRunReason, "address-not-public" | "address-unverified">;

/** What the guard refused of the page's own main document: an address it does not let through (`isRefused`), or one the site's robots.txt closes (`isClosed`). */
interface PageRefusal {
    isClosed?: boolean;
    isRefused: boolean;
}

interface GuardedPage {
    /** The protocol session of the page, for what only the protocol tells. */
    cdp: CDPSession;
    /** The last document response of the main frame that was not a redirect, since the last `resetMainDocument`. Read it when needed: it changes with each navigation. */
    mainDocument: () => Response | undefined;
    page: Page;
    /**
     * Why the page is not used for the address it came from, or undefined. Waits (`PEER_WAIT_MS` at the most) for the judgements of the responses that already came, so the answer
     * is read after them and not before; one still missing at the end of the wait refuses the page. The page was refused when any response came from an address that is not public (and not
     * one the guard lets through by name), or the address of a response could not be learned (the browser did not answer in time, or the question failed): it was reached through an address
     * the check did not judge, as a host that answers its DNS differently for the browser does, and what it shows is not used. Always undefined unless `ENGINE_PEER_CHECK` is `enforce`.
     */
    peerRefusal: () => Promise<PeerReason | undefined>;
    /** Forgets the document, before a navigation whose own answer is wanted. */
    resetMainDocument: () => void;
}

/**
 * A page of a context with both guards on it. The order is the rule: the context guard, then the protocol guard, both
 * before the first navigation, since a request already in flight when the second attaches keeps its redirects unchecked.
 * Throws `GuardUnavailableError` when the browser does not allow the protocol controls; the page must then not load a site.
 */
const openGuardedPage = async (context: BrowserContext, check: RequestGuard, hooks: GuardHooks, options: GuardOptions = {}): Promise<GuardedPage> => {
    const page = await context.newPage();
    const mode = peerCheckModeOf();
    const { isPeerAllowed } = check;

    noteMode();
    let document: Response | undefined;
    let refusedFor: PeerReason | undefined;
    const pending = new Set<Promise<void>>();
    /** Judgements that did not come in `PEER_WAIT_MS`: not waited for again, so one silent response costs the wait once. */
    const abandoned = new Set<Promise<void>>();
    const seen = new Set<string>();

    /** Counts why a page was not trusted, once per reason (a counter, never an address), and refuses it when the mode says so. A violation is the better reason and replaces an unverified one. */
    const refusePeer = (reason: PeerReason): void => {
        const counter = reason === "address-not-public" ? "engine-pin-violation" : "engine-pin-unverified";

        if (!seen.has(counter)) {
            seen.add(counter);
            counted(counter);
        }

        if (mode === "enforce" && refusedFor !== "address-not-public") {
            refusedFor = reason;
        }
    };

    // The address a response came from is known only after the connection was made: a page that was reached through a non-public one is told apart here, not prevented.
    const judgePeer = async (response: Response): Promise<void> => {
        let server: Awaited<ReturnType<Response["serverAddr"]>>;

        try {
            server = await response.serverAddr();
        } catch {
            // The browser says an address for every response it made, and fails only when the page or the connection is gone: a script can request an address and close the
            // page, so an answer that could not be had is never taken as "public", whatever the cause.
            refusePeer("address-unverified");

            return;
        }

        // No address: a cache, a `data:` document or a response the browser made up. Nothing was connected to.
        if (server !== null && server.ipAddress !== "" && !isPeerAllowed(response.url(), server.ipAddress)) {
            refusePeer("address-not-public");
        }
    };

    page.on("response", (response) => {
        try {
            const status = response.status();

            if (response.request().isNavigationRequest() && response.frame() === page.mainFrame() && (status < 300 || status >= 400)) {
                document = response;
            }
        } catch {
            // A response of a frame that is gone.
        }

        if (mode === "off") {
            return;
        }

        const judging = judgePeer(response).finally(() => {
            pending.delete(judging);
        });

        pending.add(judging);
    });

    // Behind the pinning proxy the browser's connection to an address that is not public is refused by the proxy, which says so on this channel before it answers. The page then fails
    // with an error that looks like any failed connection, so the refusal is told to the guard's hooks: a refused main document is `blocked`, as one the guard refused by name.
    // The browser may connect before the page's request is known to us, so the order of the two does not matter: a refusal is kept for a moment, and a document that asks for a refused address after it is judged the same.
    const documents = new Map<string, string>();
    const refused = new Map<string, number>();
    let isPinRefusalCounted = false;
    // Bound to this run's timeline: the proxy and the browser's events call from contexts of their own, and the count belongs to the check that opened the page.
    const refuseDocument = AsyncResource.bind((url: string): void => {
        if (!isPinRefusalCounted) {
            isPinRefusalCounted = true;
            counted("engine-pin-refused");
        }

        hooks.onRefused({ isForeign: false, isSubframe: false, resourceType: "document", url });
    });

    // Only the refusals of the proxy this page's own browser is behind: another check's browser has a proxy of its own.
    const proxyPort = pinnedPortOf(context.browser());

    if (proxyPort !== undefined) {
        page.on("request", (request) => {
            try {
                const key = pinKeyOfUrl(request.url());

                if (key === undefined || !request.isNavigationRequest() || request.frame() !== page.mainFrame()) {
                    return;
                }

                if (documents.has(key) || documents.size < MAX_PIN_DOCUMENTS) {
                    documents.set(key, request.url());
                }

                if (Date.now() - (refused.get(key) ?? Number.NEGATIVE_INFINITY) < PIN_REFUSAL_MEMORY_MS) {
                    refuseDocument(request.url());
                }
            } catch {
                // A request whose frame the browser cannot name is not known to be the main document.
            }
        });

        const unsubscribe = onPinRefused((refusal: PinRefusal) => {
            if (refusal.proxyPort !== proxyPort) {
                return;
            }

            const key = pinKeyOf(refusal.host, refusal.port);
            const url = documents.get(key);
            const at = Date.now();

            // Old refusals go, and a full map forgets its oldest: a page that is refused many addresses must not stop the proxy's verdict from being remembered.
            for (const [kept, since] of refused) {
                if (at - since >= PIN_REFUSAL_MEMORY_MS) {
                    refused.delete(kept);
                }
            }

            refused.delete(key);

            if (refused.size >= MAX_PIN_DOCUMENTS) {
                const oldest = refused.keys().next();

                if (oldest.done !== true) {
                    refused.delete(oldest.value);
                }
            }

            refused.set(key, at);

            if (url !== undefined) {
                refuseDocument(url);
            }
        });

        page.once("close", unsubscribe);
    }

    await guardContext(context, page, check, hooks, options);

    // The header of a verified check goes only through the protocol guard, which decides it for each request and each hop of a redirect: the context guard above never adds it.
    const cdp = await guardHops(context, page, check, hooks, { ...options, checkHeader: options.checkHeader ?? checkHeaderGrant() });

    /** Waits for the judgements of the responses that came so far; after it `refusedFor` says what they came to. */
    const judgePeers = async (): Promise<void> => {
        // The responses that came before this call. One that comes during the wait is the next call's to judge, not a missing answer.
        const asked = [...pending].filter((judging) => !abandoned.has(judging));
        let timer: ReturnType<typeof setTimeout> | undefined;

        await Promise.race([
            Promise.allSettled(asked),
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, PEER_WAIT_MS);
            }),
        ]);
        clearTimeout(timer);

        // An answer that did not come is not a pass.
        const silent = asked.filter((judging) => pending.has(judging));

        if (silent.length > 0) {
            for (const judging of silent) {
                abandoned.add(judging);
            }

            refusePeer("address-unverified");
        }
    };

    return {
        cdp,
        mainDocument: () => document,
        page,
        peerRefusal: async () => {
            await judgePeers();

            return refusedFor;
        },
        resetMainDocument: () => {
            document = undefined;
        },
    };
};

/** What the guard refused of the page's own main document, as the reason the page was not read, or undefined. A document that is refused outranks one the site's robots.txt closes. */
const refusedReason = (refusal: PageRefusal): NotRunReason | undefined => {
    if (refusal.isRefused) {
        return "blocked";
    }

    return refusal.isClosed === true ? "page-not-read" : undefined;
};

/** Why the page the browser shows is not used, or undefined: an address the guard refused, an address the page was reached through that is not public, or a document the site's robots.txt closes. Waits for the judgements of the responses that came so far. */
const unusedReason = async (guarded: Pick<GuardedPage, "peerRefusal">, refusal: PageRefusal): Promise<NotRunReason | undefined> => {
    const peer = await guarded.peerRefusal();

    // An address the guard refused outranks one the page was reached through; a document the file closes comes last.
    return refusal.isRefused ? "blocked" : (peer ?? refusedReason(refusal));
};

/**
 * Runs the body of a browser step and judges the page once more at its end, so a script that took the page to a closed or refused address, or to another host, after the load,
 * or a late response from a non-public address, drops what the step read, whatever the step's own exits said: the result is `failed` with the reason then. The step has one exit that
 * matters instead of one at each of its returns. A body that throws because the page it was reading left (its context is destroyed) gets the reason the guard recorded, when there
 * is one; any other failure, and a browser that cannot be guarded, is the caller's. Asked before the page is closed: afterwards every pending lookup would fail as unverified.
 */
const withPageVerdict = async <T>(
    guarded: Pick<GuardedPage, "peerRefusal">,
    refusal: PageRefusal,
    body: () => Promise<T>,
    failed: (reason: NotRunReason) => T,
): Promise<T> => {
    let result: T;

    try {
        result = await body();
    } catch (error) {
        const reason = error instanceof GuardUnavailableError ? undefined : refusedReason(refusal);

        if (reason === undefined) {
            throw error;
        }

        return failed(reason);
    }

    const reason = await unusedReason(guarded, refusal);

    return reason === undefined ? result : failed(reason);
};

/** Facts for the challenge check, read from the page itself. Runs inside the page, so it uses nothing from this module. */
const challengeFacts = (): { hasMarker: boolean; textLength: number; title: string } => {
    return {
        hasMarker:
            document.querySelector(
                '#challenge-form, #cf-challenge-running, .cf-browser-verification, #px-captcha, [id^="cf-chl"], form[action*="__cf_chl"]',
            ) !== null,
        // eslint-disable-next-line unicorn/prefer-dom-node-text-content -- the rendered text, as the consent capture reads it
        textLength: document.documentElement.innerText.length,
        title: document.title.slice(0, 200),
    };
};

const HTML_TYPE = /\b(?:html|xhtml)\b/i;

/** The most frame hosts a page's refusals name: the count says how many frames there were, the hosts only give an idea of what they were. */
const MAX_FRAME_HOSTS = 3;

/** A page of a fresh context with both guards on it, whether the guard refused the document itself, and which frames it did not load. */
const guardedPage = async (
    context: BrowserContext,
    check: RequestGuard,
    /** For a check that follows robots.txt: whether the check may read a document the page requests, its redirects included (`GuardOptions.isDocumentAllowed`). */
    isDocumentAllowed?: (url: string) => Promise<boolean>,
): Promise<{ frames: PerformanceFrames; guarded: GuardedPage; refusal: PageRefusal }> => {
    const refusal: PageRefusal = { isRefused: false };
    const frames: PerformanceFrames = { count: 0, hosts: [] };
    const onRefused = (refused: {
        isClosedBySite?: boolean;
        isForeign?: boolean;
        isFrameRefused?: boolean;
        isSubframe?: boolean;
        resourceType: string;
        url?: string;
    }): void => {
        // A frame's own document is a frame; the images and scripts it would have loaded are not counted again.
        if (refused.isFrameRefused === true && refused.resourceType === "document") {
            frames.count += 1;

            const host = refused.url !== undefined && URL.canParse(refused.url) ? new URL(refused.url).hostname : "";

            if (host !== "" && !frames.hosts.includes(host) && frames.hosts.length < MAX_FRAME_HOSTS) {
                frames.hosts.push(host);
            }
        }

        // A refused frame inside the page is not a refused page.
        if (isMainDocumentRefusal(refused)) {
            // A document the site's robots.txt closes is a page that was not read, not an address the guard refused.
            if (refused.isClosedBySite === true) {
                refusal.isClosed = true;
            } else {
                refusal.isRefused = true;
            }
        }
    };

    return {
        frames,
        guarded: await openGuardedPage(context, check, { onRefused }, { ...(isDocumentAllowed !== undefined && { isDocumentAllowed }), refuseFrames: true }),
        refusal,
    };
};

/** Whether an error answer is the page of a bot challenge, by the test every browser step applies to the pages it loads, so a 403 that is one is not told as a page that failed. */
const isChallengeAnswer = async (page: Page, response: Response): Promise<boolean> => {
    try {
        const facts = await page.evaluate(challengeFacts);

        return isChallengePage({
            hasMarker: facts.hasMarker,
            headers: response.headers(),
            status: response.status(),
            textLength: facts.textLength,
            title: facts.title,
        });
    } catch {
        return false;
    }
};

/** The document the address gave, or why there is none. */
const loadDocument = async (
    guarded: GuardedPage,
    refusal: PageRefusal,
    url: string,
    timeout: number,
    /** True for a start page that may move to another address of its own (an alias domain): the caller files it under the address it reached and compares that with the page loader's. */
    isOtherSiteAllowed = false,
): Promise<NotRunReason | Response> => {
    const { mainDocument, page } = guarded;
    let failure: unknown;

    try {
        await page.goto(url, { timeout, waitUntil: "load" });
    } catch (error) {
        failure = error;
    }

    const unused = await unusedReason(guarded, refusal);

    if (unused !== undefined) {
        return unused;
    }

    const response = mainDocument();
    // The site asked to be left alone, or the page sends the browser round in a circle: the guard held the load back, and the check's ledger says why.
    const stopped = response === undefined ? hostLedger()?.browserStopped(url) : undefined;

    if (stopped !== undefined) {
        return stopped;
    }

    if (response !== undefined && isRateLimit({ headers: response.headers(), status: response.status() })) {
        hostLedger()?.stop(url, "rate-limited");

        return "rate-limited";
    }

    // A file the browser shows with its own viewer, or downloads, is not a page that axe can read.
    if (response !== undefined && !HTML_TYPE.test(response.headers()["content-type"] ?? "")) {
        return "not-a-page";
    }

    // The load event may not come in time; what the page showed so far is still a page.
    const isTimeout = failure instanceof Error && failure.name === "TimeoutError";

    if (failure !== undefined && (!isTimeout || response === undefined)) {
        return isTimeout ? "timeout" : "error";
    }

    if (response !== undefined && response.status() >= 400 && (await isChallengeAnswer(page, response))) {
        return "challenge-page";
    }

    if (response === undefined || response.status() >= 400 || !page.url().startsWith("http")) {
        return "error";
    }

    // An address that redirects to another site says nothing about the site that was asked for.
    return !isOtherSiteAllowed && isOnOtherSite(page.url(), url) ? "site-differs" : response;
};

export type { GuardedPage, PageRefusal, PeerCheckMode, PeerReason, Register };
export {
    challengeFacts,
    closeAll,
    CONTEXT_OPTIONS,
    guardedPage,
    loadDocument,
    openBrowser,
    openGuardedPage,
    peerCheckModeOf,
    peerCheckNoteOf,
    runWithinDeadline,
    withPageVerdict,
};
