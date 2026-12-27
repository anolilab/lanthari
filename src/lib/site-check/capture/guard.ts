import type { BrowserContext, CDPSession, Page, Request, Route } from "playwright-core";

import type { ResolveAddresses } from "@/lib/public-url/guard";
import { createHostGuard } from "@/lib/public-url/guard";
import type { AddressPolicy } from "@/lib/public-url/url";
import { isAllowedHostname, isPublicIp, NO_ADDRESS_POLICY } from "@/lib/public-url/url";
import type { CheckHeaderGrant } from "@/lib/site-check/check-header";
import { headersForRequest } from "@/lib/site-check/check-header";
import type { HostLedger } from "@/lib/site-check/host-ledger";
import { hostLedger } from "@/lib/site-check/host-ledger";

/**
 * Keeps a captured page from reaching a non-public address. The checked site is untrusted: it can embed an address of the
 * server's own network, redirect to one, open a popup to one, open a WebSocket to one or start a worker that does. Six layers
 * cover that.
 *
 * Layer 1, a route on the browser context, refuses a request whose host is not public. A context route reaches the pages a
 * page opens, which a route on one page would miss. It sees the first URL of a request, not the hops of a redirect.
 *
 * Layer 2, a browser-protocol session on the page, pauses every request, hops of a redirect included, and refuses the same
 * way. It must be attached before the page navigates: a request in flight when it attaches keeps its hops unchecked. It is also the one place a
 * verified check's header reaches the browser's requests (`GuardOptions.checkHeader`): added per request and per hop for the verified site's own https
 * origins, so a hop to another host goes without it. A request this session does not see (a popup, a frame in a process of its own) gets none.
 *
 * Layer 3: only the page the capture opened is loaded. A popup the site opens belongs to no session of ours, so each of its
 * requests is refused, and the hops of its redirects never matter.
 *
 * Layer 4: WebSockets are refused. A route can only forward one from this server's own network, which is worse than refusing it.
 *
 * Layer 5, best effort: an init script removes `RTCPeerConnection` and `WebTransport` from every frame, since their UDP
 * traffic passes no route, and `Worker` and `SharedWorker`, since an init script does not run inside a worker, so a
 * WebSocket opened there would be neither refused nor seen. A page that needs them does not get them. It depends on the
 * page's own JavaScript environment, so a script that finds a pristine constructor could undo it; layer 6 does not.
 *
 * Layer 6, the browser protocol: `Target.setAutoAttach` with `waitForDebuggerOnStart` on the page holds every dedicated
 * worker at its first instruction and never resumes it, so while the page is loaded no line of it runs and nothing it would
 * open exists. Measured: when the page is torn down (a reload, a close) the browser lets a held worker run its first
 * statements before it ends it. A `fetch` or an XHR from those statements is paused by layer 2 and refused, but a WebSocket is
 * seen by no layer of the protocol, so a worker that was started at all can open one at that moment. Only layer 5, which
 * keeps the worker from being created, closes that, and it is the one layer that can be undone by the page. A shared or
 * service worker belongs to no page, so a session on the browser attaches to them and closes each one of this context. Each
 * is recorded as a refused request. Both are set before the first navigation. It does not depend on the page's JavaScript:
 * the `blob:` and `data:` workers, a worker from a constructor taken out of an iframe and a `SharedWorker` are all held.
 * A browser that does not allow these sessions (a remote provider may not) cannot be guarded: `guardHops` throws
 * `GuardUnavailableError` and the state is not tested, never captured unguarded.
 *
 * Not covered: the first navigation of a frame from another site (a separate process in the browser) is checked at its
 * first URL only; the hops of its redirect are not, and a worker that such a frame starts belongs to the frame's process, not
 * to the page, so layer 6 does not see it (`refuseFrames` and layer 5 do). The check of each host resolves the name itself,
 * and the browser resolves it again: a host that resolves differently the second time (DNS rebinding) gets through these
 * layers, which judge a name and never the address that is connected to.
 *
 * Layer 7, the pinning proxy (`ENGINE_PINNED_PROXY=1`, `pinning.ts`, `src/server/pinned-proxy.ts`), closes that gap for the browser the engine
 * launches itself: the browser is started behind a SOCKS5 proxy of its own in the engine's process, does no lookup of its own for a name, and the proxy
 * resolves and connects with the same judgement as the HTTP fetcher, to the address it judged and no other. Loopback is not bypassed
 * (`--proxy-bypass-list=<-loopback>`), QUIC is off, and a refusal is told to the page (`isRefused`), so the step ends `blocked`. Layers 1 to 6 stay
 * the policy layer (robots.txt, frames, the ledger) and for everything that is not TCP. It is off by default; with it off, or for a remote browser
 * (`BROWSER_WS_ENDPOINT`, which cannot take launch flags and is not used while pinning is on), the gap is open and a capture must run on a browser
 * that cannot reach the server's network or the cloud metadata address. The guard is one control of two.
 *
 * After the fact, not a layer: `openGuardedPage` reads the address each response came from (`PeerCheck`) and ends a page that any
 * response reached through a non-public one, or whose address it could not learn. It is for the unpinned browser: behind the proxy the address is the proxy's, so it is off then. The connection is already made when that is known,
 * so this detects a rebound host, it does not prevent the request; what it prevents is the use of the page. See the README ("After the
 * fact") for the windows that stay open.
 */

interface RefusedRequest {
    /** True when the request came from a page the capture did not open, such as a popup. */
    isForeign?: boolean;

    /**
     * True when the request was refused only because it belongs to a frame inside the page and `refuseFrames` is set, so the
     * frame's content was not looked at. It is not set for a request the host check refused, nor for a popup's.
     */
    isFrameRefused?: boolean;
    /** True when the request was refused only because the site's robots.txt closes the address (`GuardOptions.isDocumentAllowed`): the address itself is public and nothing was wrong with it. */
    isClosedBySite?: boolean;
    /** True when the request belongs to a frame inside the page, not to the page's own main frame. Only the main frame's document decides whether a page was refused. */
    isSubframe?: boolean;
    resourceType: string;
    url: string;
}

/** True when the refused request is the page's own main document, which is what decides that a page was not read: a frame inside the page, a popup and a script or an image are not. */
const isMainDocumentRefusal = (refused: Pick<RefusedRequest, "isForeign" | "isSubframe" | "resourceType">): boolean =>
    refused.resourceType === "document" && refused.isForeign !== true && refused.isSubframe !== true;

interface GuardOptions {
    /**
     * The header a verified check gives its own site (`check-header.ts`). Only the protocol session of layer 2 adds it, for each request and each hop of a redirect from that request's own address; the
     * context route never does (a header a route adds is carried over every redirect by the browser driver, to another host as well), and nothing sets it for the whole context. Without it the
     * session continues every request as it always did. A page opened through `openGuardedPage` takes the grant of the check it runs in when none is passed.
     */
    checkHeader?: CheckHeaderGrant | undefined;
    /**
     * Asks, for each document the page's own main frame requests, the page's address and each hop of its redirects, whether the check may read it (a check that follows the
     * site's robots.txt: the file of the address's own host decides). A document it refuses is not requested, and the refusal says `isClosedBySite`. Without it every
     * document the host check lets through is requested.
     */
    isDocumentAllowed?: ((url: string) => Promise<boolean>) | undefined;
    /**
     * Refuses every request a frame inside the page makes, its own document included. The session of the page does not see a
     * frame from another site, so a redirect of one of that frame's requests is not checked. Refusing frames closes that gap.
     * What a frame would have loaded, and a banner that lives in one, is not looked at; each such refusal is marked
     * `isFrameRefused`, so the report can say so.
     */
    refuseFrames?: boolean | undefined;

    /**
     * Leaves out the init script of layer 5, so a test can show that the protocol control (layer 6) holds a worker on its own.
     * A capture started from a visitor's request never passes it.
     */
    withoutScriptLayer?: boolean | undefined;
}

interface RequestGuardOptions {
    /**
     * Hosts to let through although they are not public, on every port. For tests that serve a page from this machine. A capture
     * started from a visitor's request never passes it, so the default stays public-only. Prefer `policy`, which names the port.
     */
    allow?: ((hostname: string) => boolean) | undefined;
    /** The most distinct hosts one guard looks up (`MAX_HOSTS_PER_GUARD` when missing); a new host past it is refused. */
    maxHosts?: number | undefined;
    /** Called each time a host was refused only because the guard had reached `maxHosts`, so the caller can say the page was not read in full. */
    onHostLimit?: (() => void) | undefined;
    /** The `host:port` pairs to let through although they are not public, and only those. Defaults to none. */
    policy?: AddressPolicy | undefined;
    resolve?: ResolveAddresses | undefined;
}

/** Schemes the browser handles itself: they reach no network. */
const LOCAL_SCHEMES = new Set(["about:", "blob:", "data:"]);

const isLocalScheme = (url: string): boolean => URL.canParse(url) && LOCAL_SCHEMES.has(new URL(url).protocol);

/**
 * How many distinct hosts one guard looks up. The biggest real pages ask for well under a hundred; a page that asks for more is one that
 * names a new host in every request, and each of them would be a lookup and a cache entry for the length of the guard.
 */
const MAX_HOSTS_PER_GUARD = 500;

/**
 * Whether the address a response came from (the browser's `remoteIPAddress`) is one the page may have been served from: a public
 * one, or any address for a URL that `allow` or `policy` lets through by name, which is how a test serves a page from this machine.
 * It is read after the connection is made, so it detects a host that resolved differently for the browser than for the guard
 * (DNS rebinding); it does not stop the connection.
 */
type PeerCheck = (url: string, address: string) => boolean;

/** A request guard, with the rule for the address a response of an allowed request may come from. */
type RequestGuard = ((url: string) => Promise<boolean>) & { isPeerAllowed: PeerCheck };

/** The browser spells an IPv6 address with brackets in some places and without in others; a scope id is not part of the address. */
const addressOfPeer = (address: string): string => address.replaceAll(/^\[|\]$/g, "").replace(/%.*$/, "");

/** True when this address is on the public internet. */
const isPublicPeer = (address: string): boolean => isPublicIp(addressOfPeer(address));

/** True when a request to this URL may be made. DNS is asked once per host for the length of one guard, for at most `maxHosts` hosts. */
const createRequestGuard = (options: RequestGuardOptions = {}): RequestGuard => {
    const checkHost = createHostGuard(options.resolve, { maxHosts: options.maxHosts ?? MAX_HOSTS_PER_GUARD, onLimit: options.onHostLimit });
    const policy = options.policy ?? NO_ADDRESS_POLICY;
    const isExempt = (url: URL): boolean => options.allow?.(url.hostname) === true || policy.allows(url);

    const check = async (rawUrl: string): Promise<boolean> => {
        if (!URL.canParse(rawUrl)) {
            return false;
        }

        const url = new URL(rawUrl);

        if (url.protocol !== "https:" && url.protocol !== "http:") {
            return false;
        }

        if (isExempt(url)) {
            return true;
        }

        return isAllowedHostname(url.hostname) && (await checkHost(url.hostname));
    };

    const isPeerAllowed: PeerCheck = (rawUrl, address) => isPublicPeer(address) || (URL.canParse(rawUrl) && isExempt(new URL(rawUrl)));

    return Object.assign(check, { isPeerAllowed });
};

/** Whether the frame that made a request belongs to the page the capture opened. `undefined` when the browser does not say. */
const ownerOf = (request: Request, page: Page): boolean | undefined => {
    try {
        return request.frame().page() === page;
    } catch {
        // A navigation request issued before its frame exists, which is how a popup's first request looks.
        return undefined;
    }
};

const blockUnroutedApis = (): void => {
    for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport", "Worker", "SharedWorker"]) {
        Object.defineProperty(globalThis, name, { configurable: true, value: undefined, writable: true });
    }
};

/** True when the request belongs to a frame inside the page. A request whose frame the browser cannot name is not known to be one. */
const isSubframeRequest = (request: Request, page: Page): boolean => {
    try {
        return request.frame() !== page.mainFrame();
    } catch {
        return false;
    }
};

/** Fails closed: a request whose frame the browser cannot name is not known to be this page's, so it is refused. */
const isOwnRequest = (request: Request, page: Page, options: GuardOptions): boolean => {
    if (ownerOf(request, page) !== true) {
        return false;
    }

    return options.refuseFrames !== true || request.frame() === page.mainFrame();
};

interface GuardHooks {
    /** Called for every request the guard refuses, with the browser's request when it has one. */
    onRefused: (refused: RefusedRequest, request?: Request) => void;
    /** Called for every request the context route sees, before it is decided. */
    onSeen?: (request: Request) => void;
}

/** Layers 1, 3 and 4: the context route and the WebSocket route. Install before the first page opens. */
const guardContext = async (
    context: BrowserContext,
    page: Page,
    check: (url: string) => Promise<boolean>,
    hooks: GuardHooks,
    options: GuardOptions = {},
): Promise<void> => {
    // Layer 5, best effort: peer connections and WebTransport send UDP that no route sees, and a worker's WebSocket is not seen either.
    if (options.withoutScriptLayer !== true) {
        await context.addInitScript(blockUnroutedApis);
    }

    await context.route("**/*", async (route: Route) => {
        const request = route.request();

        hooks.onSeen?.(request);

        const isOwn = isOwnRequest(request, page, options);
        const isHostAllowed = isOwn && (await check(request.url()));
        // Only the page's own documents are the pages the check reads: its images and scripts are what a visitor's browser loads with them.
        const isClosedBySite =
            isHostAllowed &&
            options.isDocumentAllowed !== undefined &&
            request.resourceType() === "document" &&
            !(await options.isDocumentAllowed(request.url()));
        const isAllowed = isHostAllowed && !isClosedBySite;
        // Of the page, but refused only for being in a frame: the frame was not looked at. A popup's request is not of the page.
        const isFrameRefused = !isOwn && options.refuseFrames === true && ownerOf(request, page) === true && isSubframeRequest(request, page);

        try {
            if (isAllowed) {
                await route.continue();
            } else {
                hooks.onRefused(
                    {
                        ...(isClosedBySite && { isClosedBySite }),
                        ...(isFrameRefused && { isFrameRefused }),
                        isForeign: !isOwn,
                        isSubframe: isSubframeRequest(request, page),
                        resourceType: request.resourceType(),
                        url: request.url(),
                    },
                    request,
                );
                await route.abort("blockedbyclient");
            }
        } catch {
            // The page went away while the request was waiting; there is nothing left to continue or abort.
        }
    });

    await context.routeWebSocket("**/*", async (socket) => {
        hooks.onRefused({ resourceType: "websocket", url: socket.url() });
        await socket.close({ code: 1008, reason: "refused" });
    });
};

interface PausedRequest {
    frameId?: string;
    request: { headers?: Record<string, string>; url: string };
    requestId: string;
    resourceType?: string;
}

/**
 * Lets a request the guard allows go on. With a check header to give (`check-header.ts`), this is the one place the browser's requests get it: decided from this request's own address, so
 * every hop of a redirect is judged alone, and a copy of the header the request already carries is taken out first. A request that is not for the site, and carries no copy, goes on
 * as it is. If the browser refuses the changed list, whatever the reason, the request goes on as the browser made it (no list at all): it is never left paused, and never sent with the header by a second try.
 */
const continuePaused = async (session: CDPSession, event: PausedRequest, grant: CheckHeaderGrant | undefined): Promise<void> => {
    const headers = grant === undefined ? undefined : headersForRequest(grant, event.request.url, event.request.headers ?? {});

    if (headers === undefined) {
        await session.send("Fetch.continueRequest", { requestId: event.requestId });

        return;
    }

    try {
        await session.send("Fetch.continueRequest", { headers, requestId: event.requestId });
    } catch {
        await session.send("Fetch.continueRequest", { requestId: event.requestId });
    }
};

/**
 * The id of the page's main frame, read before the page navigates: asking while a navigation is paused would wait for the
 * very request that is paused. The main frame keeps its id across navigations. Undefined when the browser does not say.
 */
const mainFrameIdOf = async (session: CDPSession): Promise<string | undefined> => {
    try {
        const { frameTree } = await session.send("Page.getFrameTree");

        return frameTree.frame.id;
    } catch {
        return undefined;
    }
};

/**
 * How often a page session may load one address as its page, redirect hops included. A visit loads an address twice (the load and the reload) and a
 * click may reload it once more; a page that sends the browser back to itself with a script or a meta tag, which no server answer shows, is cut at the
 * seventh and reported to the check's ledger. Chromium's own limit is 20 redirects for one load.
 */
const MAX_PAGE_LOADS_PER_ADDRESS = 6;

/** The address without its fragment, which is the same page. */
const addressOf = (url: string): string => {
    if (!URL.canParse(url)) {
        return url;
    }

    const parsed = new URL(url);

    parsed.hash = "";

    return parsed.href;
};

const pauseRequests = async (
    session: CDPSession,
    check: (url: string) => Promise<boolean>,
    hooks: Pick<GuardHooks, "onRefused">,
    ledger?: HostLedger,
    isDocumentAllowed?: GuardOptions["isDocumentAllowed"],
    checkHeader?: CheckHeaderGrant,
): Promise<void> => {
    const mainFrameId = await mainFrameIdOf(session);
    const loads = new Map<string, number>();

    /** Whether the page may load this address once more. A refusal is for the ledger: the state or the step that sees it ends in `redirects`. */
    const allowLoad = (url: string): boolean => {
        const count = (loads.get(addressOf(url)) ?? 0) + 1;

        loads.set(addressOf(url), count);

        if (ledger?.browserStopped(url) !== undefined) {
            return false;
        }

        if (count > MAX_PAGE_LOADS_PER_ADDRESS) {
            ledger?.loop(url);

            return false;
        }

        return true;
    };

    session.on("Fetch.requestPaused", (event: PausedRequest) => {
        const decide = async (): Promise<void> => {
            const isAllowed = isLocalScheme(event.request.url) || (await check(event.request.url));
            const isPageLoad =
                event.resourceType?.toLowerCase() === "document" && (mainFrameId === undefined || event.frameId === undefined || event.frameId === mainFrameId);

            if (isAllowed) {
                // A site that asked to be left alone gets nothing more, a script or an image included, and a page that loads itself again and again is not loaded again.
                if (ledger?.stopped(event.request.url) !== undefined || (isPageLoad && !allowLoad(event.request.url))) {
                    await session.send("Fetch.failRequest", { errorReason: "Aborted", requestId: event.requestId });

                    return;
                }

                // A check that follows robots.txt asks the file of the address's host about each document the page loads, each hop of a redirect included, before it is requested.
                if (isPageLoad && isDocumentAllowed !== undefined && !(await isDocumentAllowed(event.request.url))) {
                    hooks.onRefused({ isClosedBySite: true, isSubframe: false, resourceType: "document", url: event.request.url });
                    await session.send("Fetch.failRequest", { errorReason: "BlockedByClient", requestId: event.requestId });

                    return;
                }

                await continuePaused(session, event, checkHeader);

                return;
            }

            hooks.onRefused({
                isSubframe: mainFrameId !== undefined && event.frameId !== undefined && event.frameId !== mainFrameId,
                resourceType: (event.resourceType ?? "other").toLowerCase(),
                url: event.request.url,
            });
            await session.send("Fetch.failRequest", { errorReason: "BlockedByClient", requestId: event.requestId });
        };

        const decideQuietly = async (): Promise<void> => {
            try {
                await decide();
            } catch {
                // The page closed while a request waited for its answer; the request is gone with it.
            }
        };

        void decideQuietly();
    });
    await session.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
};

/** Thrown when the protocol controls cannot be put in place. The capture must not go on: the browser is not guarded. */
class GuardUnavailableError extends Error {
    // The browser's own error is dropped: from a remote provider it may carry the endpoint and its token.
    public constructor() {
        super("The browser does not allow the protocol controls that keep a page from reaching a private address.");
        this.name = "GuardUnavailableError";
    }
}

interface AttachedTarget {
    sessionId: string;
    targetInfo: { browserContextId?: string; targetId: string; type: string; url: string };
}

/** Auto-attach reaches only these. Any other target, a frame from another site included, is left alone: holding it would hang the page. */
const WORKER_FILTER = [{ type: "worker" }, { type: "shared_worker" }, { type: "service_worker" }, { exclude: true }];

const AUTO_ATTACH = { autoAttach: true, filter: WORKER_FILTER, flatten: true, waitForDebuggerOnStart: true };

/**
 * Layer 6: holds every worker the page starts, at the first instruction, and never lets it go. A dedicated worker is
 * attached to the page; the browser then waits for every client to resume it, and ours never does. Detaching would resume
 * it, so the session stays attached. The browser refuses to close a dedicated worker, which is why it is held instead.
 */
const holdWorkers = async (session: CDPSession, hooks: Pick<GuardHooks, "onRefused">): Promise<void> => {
    session.on("Target.attachedToTarget", (event: AttachedTarget) => {
        hooks.onRefused({ resourceType: event.targetInfo.type, url: event.targetInfo.url });
    });
    await session.send("Target.setAutoAttach", AUTO_ATTACH);
};

/**
 * A shared worker belongs to no page, so a page session never sees it; only a session on the browser does. It is closed.
 * One that belongs to another context of the same browser is none of this capture's business: it is let go unchanged.
 */
const closeSharedWorkers = async (browserSession: CDPSession, contextId: string, hooks: Pick<GuardHooks, "onRefused">): Promise<void> => {
    browserSession.on("Target.attachedToTarget", (event: AttachedTarget) => {
        const act = async (): Promise<void> => {
            const { browserContextId } = event.targetInfo;

            // A target whose context the browser does not name is closed: letting it go would run it.
            if (browserContextId !== undefined && browserContextId !== contextId) {
                await browserSession.send("Target.detachFromTarget", { sessionId: event.sessionId });

                return;
            }

            hooks.onRefused({ resourceType: event.targetInfo.type, url: event.targetInfo.url });
            await browserSession.send("Target.closeTarget", { targetId: event.targetInfo.targetId });
        };

        void act().catch(() => {
            // The worker or the browser went away while it was closed; there is nothing left to close.
        });
    });
    await browserSession.send("Target.setAutoAttach", AUTO_ATTACH);
};

/**
 * Layers 2 and 6, both on the browser protocol. Attach them to the page before the page navigates.
 *
 * Layer 2 pauses every request of the page and its workers, hops of a redirect included. A request with a scheme the browser
 * handles itself is let through; every other one passes `check`.
 *
 * Layer 6 stops every worker (dedicated, shared and service) before it runs. It fails closed: when the browser does not allow the
 * sessions it needs, this throws `GuardUnavailableError` and the capture must not load the site.
 */
const guardHops = async (
    context: BrowserContext,
    page: Page,
    check: (url: string) => Promise<boolean>,
    hooks: Pick<GuardHooks, "onRefused">,
    options: Pick<GuardOptions, "checkHeader" | "isDocumentAllowed"> = {},
): Promise<CDPSession> => {
    let session: CDPSession;

    try {
        session = await context.newCDPSession(page);
        await pauseRequests(session, check, hooks, hostLedger(), options.isDocumentAllowed, options.checkHeader);
        await holdWorkers(session, hooks);

        const browser = context.browser();
        const { targetInfo } = await session.send("Target.getTargetInfo");

        if (browser === null || targetInfo.browserContextId === undefined) {
            throw new Error("no browser session");
        }

        await closeSharedWorkers(await browser.newBrowserCDPSession(), targetInfo.browserContextId, hooks);
    } catch {
        throw new GuardUnavailableError();
    }

    return session;
};

export type { GuardHooks, GuardOptions, PeerCheck, RefusedRequest, RequestGuard, RequestGuardOptions };
export {
    createRequestGuard,
    guardContext,
    guardHops,
    GuardUnavailableError,
    isMainDocumentRefusal,
    isPublicPeer,
    MAX_HOSTS_PER_GUARD,
    MAX_PAGE_LOADS_PER_ADDRESS,
};
