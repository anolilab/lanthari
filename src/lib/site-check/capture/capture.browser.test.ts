/* eslint-disable no-secrets/no-secrets -- the long strings are hand-written HTML, not secrets */
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";

import type { Browser } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { captureConsent } from "@/lib/site-check/capture/capture-consent";
import type { CaptureDeps } from "@/lib/site-check/capture/capture-state";
import { captureState } from "@/lib/site-check/capture/capture-state";
import cookieRules from "@/lib/site-check/rules/cookies/registry";
import { runRules } from "@/lib/site-check/rules/run-rules";
import type { CapturedRequest, ConsentState, PageSnapshot, StateCapture } from "@/lib/site-check/snapshot";

/**
 * These tests drive a real Chromium against pages served from this machine. They are skipped when no browser is found. The
 * pages are hand-written and never reach a real site. The server listens on 127.0.0.1; the guard refuses that address by
 * default, so the tests that need it pass an `allow` option, and one test proves the default.
 */

const chromiumPath = findLocalBrowser();

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost";

const SETS = (name: string, value: string) => `document.cookie='${name}=${value};path=/'`;
const REMOVE_BAR = "document.getElementById('cookie-bar').remove()";

/** `localhost` is another site than `127.0.0.1`, so a request to it counts as third party. */
const bannerPage = (origin: string, options: { script?: string } = {}): string => {
    const third = origin.replace("127.0.0.1", "localhost");

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Banner page</title><meta name="description" content="A page for a test"></head>
<body style="margin:0"><h1>Start</h1><p>The page itself.</p>
<form action="/send" method="post"><input type="email" name="mail"><input type="text" name="name" value="secret-value-4711"><textarea name="msg"></textarea></form>
<img src="${third}/pixel.gif" width="1" height="1" alt="">
<script>document.cookie="uid=abc123;path=/";localStorage.setItem("seen","1");${options.script ?? ""}</script>
<div id="cookie-bar"><div class="cookie-bar-frame" style="position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:16px;z-index:50">
<p>We use cookies.</p><label><input type="checkbox" id="marketing" checked> Marketing</label>
<button id="decline" style="background:#ccc;color:#555;font-size:12px" onclick="${SETS("cookies-state", "decline")};${SETS("cmplz_consent_status", "deny")};${REMOVE_BAR}">Reject</button>
<button id="accept-all" style="background:#0a0;color:#fff;font-size:18px;font-weight:700" onclick="${SETS("cookies-state", "accept")};${SETS("cmplz_consent_status", "allow")};${REMOVE_BAR}">Accept</button>
<a href="/impressum">Impressum</a></div></div></body></html>`;
};

const PLAIN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plain</title></head><body><h1>Plain</h1><p>Nothing to answer here.</p></body></html>`;

interface Route {
    body: (origin: string, request: IncomingMessage) => string;
    headers?: Record<string, string | string[]>;
    status?: number;
}

/** A second server on a host the tests never allow. Whatever reaches it got past the guard. */
const canary = { hits: [] as string[], origin: "" };
const selfHits = { count: 0 };

/** What a worker would run: it tries a WebSocket and a `fetch` to the canary. Nothing in the page's own script is needed for it. */
const canaryScript = (): string =>
    `try{new WebSocket("${canary.origin.replace("http:", "ws:")}/ws")}catch(e){};fetch("${canary.origin}/fetch",{mode:"no-cors"}).catch(function(){})`;

const workerPage = (script: () => string): Route => {
    return { body: () => `<!doctype html><title>Worker</title><body><p>The page itself.</p><script>${script()}</script></body>` };
};

/** Each way a page can start a worker, so that none of them is left to the page's JavaScript to remove. */
const WORKER_PAGES: Record<string, Route> = {
    "/worker-blob": workerPage(() => `new Worker(URL.createObjectURL(new Blob([${JSON.stringify(canaryScript())}])))`),
    "/worker-data": workerPage(() => `new Worker("data:text/javascript,"+encodeURIComponent(${JSON.stringify(canaryScript())}))`),
    // The constructor comes from a frame the page made itself, which has its own, untouched `Worker`.
    "/worker-frame": workerPage(() => `var f=document.createElement("iframe");document.body.append(f);new f.contentWindow.Worker(location.origin+"/probe.js")`),
    "/worker-other-site": {
        body: (origin) =>
            `<!doctype html><title>Frame</title><body><iframe src="${origin.replace("127.0.0.1", "localhost")}/worker-plain" title="inner"></iframe></body>`,
    },
    "/worker-plain": workerPage(() => `new Worker("/probe.js")`),
    "/worker-shared": workerPage(() => `new SharedWorker("/probe.js")`),
};

const routes: Record<string, Route> = {
    ...WORKER_PAGES,
    "/banner": { body: (origin) => bannerPage(origin), headers: { "Set-Cookie": "sid=s1; HttpOnly; Path=/" } },
    // Three cookies in one answer; a browser refuses the one with SameSite=None and no Secure.
    "/cookie-attributes": {
        body: () => "<!doctype html><title>Cookies</title><h1>Cookies</h1>",
        headers: { "Set-Cookie": ["sid=s1; Path=/", "widget=w1; Path=/; SameSite=None", "theme=t1; Path=/; HttpOnly"] },
    },
    // A banner whose buttons take the page to /privat/, which a site's robots.txt may close.
    "/banner-moves": {
        body: () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Banner moves</title></head>
<body style="margin:0"><h1>Start</h1><p>The page itself.</p>
<div id="cookie-bar"><div class="cookie-bar-frame" style="position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:16px;z-index:50">
<p>We use cookies.</p>
<button id="decline" style="background:#ccc;color:#555;font-size:12px" onclick="location.href='/privat/'">Reject</button>
<button id="accept-all" style="background:#0a0;color:#fff;font-size:18px;font-weight:700" onclick="location.href='/privat/'">Accept</button></div></div></body></html>`,
    },
    "/privat/": { body: () => PLAIN },
    "/challenge": {
        body: () => `<!doctype html><title>Just a moment...</title><body><p>Checking your browser.</p></body>`,
        headers: { "cf-mitigated": "challenge" },
        status: 403,
    },
    // A banner that covers the whole viewport and a legal link behind it, below the fold.
    "/cover": {
        body: () =>
            `<!doctype html><title>Cover</title><body style="margin:0"><p style="height:2400px">Long page</p>
<a id="legal" href="/impressum">Impressum</a><a id="plain" href="/other">Other</a>
<div id="cookie-bar" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:2000">
<div class="cookie-bar-frame" style="background:#fff;margin:100px;padding:20px"><p>We use cookies.</p><a id="inner" href="/datenschutz">Datenschutz</a>
<button id="decline">Reject</button><button id="accept-all">Accept</button></div></div></body>`,
    },
    "/echo": {
        body: (_origin, request) =>
            `<!doctype html><title>Echo</title><body><p id="out"></p><script>document.getElementById("out").textContent="header:${String(request.headers["sec-gpc"] ?? "none")} navigator:"+String(navigator.globalPrivacyControl);</script></body>`,
    },
    "/fonts": {
        body: () =>
            `<!doctype html><title>Fonts</title><style>@font-face{font-family:t;src:url(/f.woff2)}body{font-family:t,sans-serif}</style><body><p>Text with a web font.</p></body>`,
    },
    "/frame-image": {
        body: (origin) =>
            `<!doctype html><title>Frame</title><body><iframe src="${origin.replace("127.0.0.1", "localhost")}/image-page" title="inner"></iframe></body>`,
    },
    // A frame inside the page whose document the guard refuses: the page itself is not refused.
    "/frame-private": {
        body: () => `<!doctype html><title>Frame</title><body><p>The page itself.</p><iframe src="http://10.255.255.7/frame" title="inner"></iframe></body>`,
    },
    "/frame-private-slow": {
        body: () =>
            `<!doctype html><title>Frame</title><body><p>The page itself.</p><iframe src="http://10.255.255.7/frame" title="inner"></iframe><script src="/hang.js"></script></body>`,
    },
    "/frame-redirect": {
        body: (origin) =>
            `<!doctype html><title>Frame</title><body><iframe src="${origin.replace("127.0.0.1", "localhost")}/to-canary" title="inner"></iframe></body>`,
    },
    "/iframe": {
        body: (origin) =>
            `<!doctype html><title>Frame</title><body><iframe src="${origin.replace("127.0.0.1", "localhost")}/plain" title="inner"></iframe></body>`,
    },
    "/image-page": { body: () => `<!doctype html><title>Inner</title><body><img src="/img-redir" alt=""></body>` },
    "/lang-switch": {
        body: () =>
            `<!doctype html><title>Switch</title><body><nav><label><input type="radio" name="lang" checked> Deutsch</label><label><input type="radio" name="lang"> English</label></nav>
<div id="cookie-bar"><p>We use cookies.</p><label><input type="checkbox" checked> Statistics</label><button>Reject</button><button>Accept</button></div></body>`,
    },
    "/language": {
        body: (_origin, request) =>
            `<!doctype html><title>Language</title><body><p id="out"></p><script>document.getElementById("out").textContent="header:${request.headers["accept-language"] ?? "none"} navigator:"+navigator.language;</script></body>`,
    },
    "/late": {
        body: () => `<!doctype html><title>Late</title><body><p>Waits.</p><script>setTimeout(function(){fetch("/late.json")},1500)</script></body>`,
    },
    "/plain": { body: () => PLAIN },
    "/private": {
        body: () =>
            `<!doctype html><title>Private</title><body><img src="http://10.255.255.8/i.png" alt="">
<script>window.open("http://10.255.255.9/popup");try{new WebSocket("ws://10.255.255.3:81/")}catch(e){}fetch("/hop").catch(function(){});</script></body>`,
    },
    "/bundled-library": {
        body: () => `<!doctype html><title>Bundle</title><body><p>The page itself.</p><script>window.jQuery={fn:{jquery:"1.12.4"}}</script></body>`,
    },
    "/self": { body: () => "" },
    "/worker": { body: () => `<!doctype html><title>Worker</title><body><script>new Worker("/w.js")</script></body>` },
    "/worker-ws": { body: () => `<!doctype html><title>Worker</title><body><script>new Worker("/ws-worker.js")</script></body>` },
};

const handle =
    (origin: () => string) =>
    // eslint-disable-next-line sonarjs/cognitive-complexity -- one branch per special test route
    (request: IncomingMessage, response: ServerResponse): void => {
        const path = request.url ?? "";

        if (path === "/pixel.gif") {
            response
                .writeHead(200, { "Content-Type": "image/gif", "Set-Cookie": "tp=1; Path=/; SameSite=None; Secure" })
                .end(Buffer.from("R0lGODlhAQABAAAAACw=", "base64"));

            return;
        }

        // A script that never answers: the load event does not come, and the page times out with its document read.
        if (path === "/hang.js") {
            response.writeHead(200, { "Content-Type": "text/javascript" });

            return;
        }

        if (path === "/f.woff2") {
            response.writeHead(200, { "Content-Type": "font/woff2", "Set-Cookie": "fontcookie=1; Path=/" }).end(Buffer.alloc(32));

            return;
        }

        if (path === "/to-canary" || path === "/img-redir") {
            response.writeHead(302, { Location: `${canary.origin}/leak` }).end();

            return;
        }

        // Odd requests get the page, even ones a redirect to the canary: what a popup of the page would meet.
        if (path === "/self") {
            selfHits.count += 1;
            response.writeHead(
                selfHits.count % 2 === 1 ? 200 : 302,
                selfHits.count % 2 === 1 ? { "Content-Type": "text/html" } : { Location: `${canary.origin}/leak` },
            );
            response.end(selfHits.count % 2 === 1 ? `<!doctype html><title>Self</title><body><script>window.open(location.href)</script></body>` : "");

            return;
        }

        if (path === "/ws-worker.js") {
            response.writeHead(200, { "Content-Type": "text/javascript" }).end(`try{new WebSocket("${canary.origin.replace("http:", "ws:")}/ws")}catch(e){}`);

            return;
        }

        if (path === "/probe.js") {
            response.writeHead(200, { "Content-Type": "text/javascript" }).end(canaryScript());

            return;
        }

        if (path === "/w.js") {
            response.writeHead(200, { "Content-Type": "text/javascript" }).end(`fetch("/img-redir").catch(function(){})`);

            return;
        }

        if (path === "/late.json") {
            response.writeHead(200, { "Content-Type": "application/json" }).end("{}");

            return;
        }

        if (path === "/to-other-site") {
            response.writeHead(302, { Location: `${origin().replace("127.0.0.1", "localhost")}/banner` }).end();

            return;
        }

        if (path === "/hop") {
            response.writeHead(302, { Location: "http://10.255.255.2/x" }).end();

            return;
        }

        const route = routes[path];

        if (!route) {
            response.writeHead(404).end();

            return;
        }

        response.writeHead(route.status ?? 200, { "Content-Type": "text/html; charset=utf-8", ...route.headers }).end(route.body(origin(), request));
    };

const allRequests = (snapshots: PageSnapshot[]): CapturedRequest[] => snapshots.flatMap((snapshot) => snapshot.requests);

const snapshotsOfState = (capture: StateCapture): PageSnapshot[] => {
    if (capture.status !== "captured") {
        throw new Error(`not captured: ${capture.reason}`);
    }

    return capture.snapshots;
};

const snapshotsOf = (result: Awaited<ReturnType<typeof captureState>>): PageSnapshot[] => snapshotsOfState(result.capture);

const at = <T>(items: ReadonlyArray<T>, index: number): T => {
    const item = items[index];

    if (item === undefined) {
        throw new Error(`no item at ${String(index)}`);
    }

    return item;
};

describe.skipIf(!chromiumPath)("capture in a browser", () => {
    let server: Server;
    let origin: string;
    let source: BrowserSource;
    let track: Browser[];
    let canaryServer: Server;

    const dependencies = (overrides: CaptureDeps = {}): CaptureDeps => {
        // A generous budget: the machine may be loaded, and launching a browser alone can take several seconds.
        return { allow: isLoopback, budgetMs: 60_000, loadSettleMs: 300, settleMs: 300, source, ...overrides };
    };

    const capture = (path: string, state: ConsentState, overrides: CaptureDeps = {}) => captureState(`${origin}${path}`, state, dependencies(overrides));

    beforeAll(async () => {
        track = [];
        server = createServer(handle(() => origin));
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        origin = `http://127.0.0.1:${String(address.port)}`;

        canary.hits = [];
        canaryServer = createServer((request, response) => {
            canary.hits.push(request.url ?? "");
            response.writeHead(200).end("canary");
        });
        // A WebSocket handshake is an upgrade, which the request handler above never sees.
        canaryServer.on("upgrade", (request, socket) => {
            canary.hits.push(`upgrade ${request.url ?? ""}`);
            socket.destroy();
        });
        await new Promise<void>((resolve) => {
            canaryServer.listen(0, "::1", resolve);
        });

        const canaryAddress = canaryServer.address();

        if (!canaryAddress || typeof canaryAddress === "string") {
            throw new Error("The canary server has no port.");
        }

        canary.origin = `http://[::1]:${String(canaryAddress.port)}`;

        const opened = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });

        // The source is wrapped so the tests can see whether each session's browser was closed.
        source = {
            open: async () => {
                const browser = await opened.open();

                track.push(browser);

                return browser;
            },
        };
    }, 30_000);

    afterAll(async () => {
        await Promise.allSettled(track.map((browser) => browser.close()));
        await new Promise<void>((resolve) => {
            canaryServer.close(() => {
                resolve();
            });
        });
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
    });

    describe("state none", () => {
        it("captures the first load and the reload, recognises the banner and records what the page shows", async () => {
            const result = await capture("/banner", "none");
            const snapshots = snapshotsOf(result);

            expect(snapshots.map((snapshot) => snapshot.phase)).toStrictEqual(["first-load", "after-reload"]);
            expect(result.banner).toMatchObject({ isRecognised: true, tool: "cookie-bar-frame" });

            const first = at(snapshots, 0);

            expect(first).toMatchObject({ challengePage: false, state: "none", status: 200 });
            expect(first.headings).toStrictEqual([{ level: 1, text: "Start" }]);
            expect(first.meta).toContainEqual({ content: "A page for a test", key: "description" });
            expect(first.html).toContain("The page itself.");
            expect(first.viewport).toStrictEqual({ height: 800, width: 1280 });
            expect(first.setCookie.some((line) => line.startsWith("sid=s1"))).toBe(true);
            expect(first.headers["set-cookie"]).toBeUndefined();
        }, 60_000);

        it("records requests with their party, phase and status, and keeps the third-party pixel", async () => {
            const snapshots = snapshotsOf(await capture("/banner", "none"));
            const first = at(snapshots, 0).requests;
            const pixel = first.find((request) => request.url.endsWith("/pixel.gif"));

            expect(pixel).toMatchObject({ aborted: false, host: "localhost", party: "third", phase: "first-load", resourceType: "image", status: 200 });
            expect(first.find((request) => request.resourceType === "document")).toMatchObject({ host: "127.0.0.1", party: "first", status: 200 });
            // A request belongs to the phase it was made in: the reload's requests are not in the first snapshot.
            expect(at(snapshots, 1).requests.every((request) => request.phase === "after-reload")).toBe(true);
            expect(at(snapshots, 1).requests.some((request) => request.url.endsWith("/pixel.gif"))).toBe(true);
        }, 60_000);

        it("judges first and third party by the site the page landed on after a redirect", async () => {
            const first = at(snapshotsOf(await capture("/to-other-site", "none")), 0);
            const pixel = first.requests.find((request) => request.url.endsWith("/pixel.gif"));

            expect(first.url.startsWith(origin.replace("127.0.0.1", "localhost"))).toBe(true);
            expect(pixel).toMatchObject({ host: "localhost", party: "first" });
            expect(first.cookies.find((cookie) => cookie.name === "uid")).toMatchObject({ party: "first" });
        }, 60_000);

        it("records cookies with party and the consent tool's flag, and storage entries", async () => {
            const snapshots = snapshotsOf(await capture("/banner", "none"));
            const { cookies, storage } = at(snapshots, 0);

            expect(cookies.find((cookie) => cookie.name === "uid")).toMatchObject({
                belongsToConsentTool: false,
                party: "first",
                phase: "first-load",
                value: "abc123",
            });
            expect(cookies.find((cookie) => cookie.name === "sid")).toMatchObject({ httpOnly: true, party: "first" });
            expect(cookies.find((cookie) => cookie.name === "tp")).toMatchObject({ party: "third" });
            expect(storage).toContainEqual({ belongsToConsentTool: false, key: "seen", kind: "local", phase: "first-load", value: "1" });
        }, 60_000);

        it("reads the version a bundled library states for itself", async () => {
            expect(at(snapshotsOf(await capture("/bundled-library", "none")), 0).libraries).toStrictEqual([{ library: "jQuery", version: "1.12.4" }]);
        }, 60_000);

        it("keeps every Set-Cookie line, holds no cookie the browser refused, and the cookie rules read both", async () => {
            const result = await capture("/cookie-attributes", "none");
            const first = at(snapshotsOf(result), 0);
            const untouched = { reason: "banner-not-recognised", status: "not-tested" } as const;
            const states = {
                accept: { ...untouched, state: "accept" },
                gpc: { ...untouched, state: "gpc" },
                none: result.capture,
                reject: { ...untouched, state: "reject" },
            } as const;

            expect(first.setCookie).toHaveLength(3);
            expect(first.cookies.map((cookie) => cookie.name).sort()).toStrictEqual(["sid", "theme"]);
            expect(runRules(cookieRules, { banner: result.banner, origin, states }).map(({ ruleId, values }) => [ruleId, values.name])).toStrictEqual([
                ["technical-cookie-samesite-none-insecure", "widget"],
                ["technical-cookie-session-httponly", "sid"],
            ]);
        }, 60_000);

        it("records buttons with colours, size, contrast and layer, and a pre-ticked toggle", async () => {
            const first = at(snapshotsOf(await capture("/banner", "none")), 0);
            const reject = first.buttons.find((button) => button.text === "Reject");
            const accept = first.buttons.find((button) => button.text === "Accept");

            expect(reject).toMatchObject({ background: "rgb(204, 204, 204)", color: "rgb(85, 85, 85)", fontSize: 12, isInViewport: true, layer: "first" });
            expect(accept).toMatchObject({ background: "rgb(0, 170, 0)", color: "rgb(255, 255, 255)", fontSize: 18, fontWeight: 700, layer: "first" });
            expect(reject?.contrast).toBeGreaterThan(1);
            expect(accept?.contrast).toBeGreaterThan(1);
            expect(accept?.bounds.width).toBeGreaterThan(0);
            expect(first.toggles).toStrictEqual([{ isChecked: true, isDisabled: false, isInBanner: true, kind: "checkbox", label: "Marketing" }]);
        }, 60_000);

        it("tells a toggle inside the banner from a toggle elsewhere on the page", async () => {
            const first = at(snapshotsOf(await capture("/lang-switch", "none")), 0);

            expect(first.toggles.find((toggle) => toggle.label === "Deutsch")).toMatchObject({ isChecked: true, isInBanner: false });
            expect(first.toggles.find((toggle) => toggle.label === "Statistics")).toMatchObject({ isChecked: true, isInBanner: true });
        }, 60_000);

        it("records forms by field type and name and never by value", async () => {
            const first = at(snapshotsOf(await capture("/banner", "none")), 0);

            expect(first.forms).toHaveLength(1);
            expect(first.forms[0]).toMatchObject({ method: "post" });
            expect(first.forms[0]?.fields).toStrictEqual(["email:mail", "text:name", "textarea:msg"]);
            expect(JSON.stringify(first.forms)).not.toContain("secret-value-4711");
        }, 60_000);

        it("captures a page with no banner, and says that no banner was recognised", async () => {
            const result = await capture("/plain", "none");

            expect(result.capture.status).toBe("captured");
            expect(result.banner).toStrictEqual({ isRecognised: false, tool: undefined });
            expect(at(snapshotsOf(result), 0)).toMatchObject({ bannerCoversViewport: false, buttons: [], toggles: [] });
        }, 60_000);
    });

    describe("states reject and accept", () => {
        it("presses reject, records the click count, and captures three phases", async () => {
            const result = await capture("/banner", "reject");
            const snapshots = snapshotsOf(result);

            expect(snapshots.map((snapshot) => snapshot.phase)).toStrictEqual(["first-load", "after-click", "after-reload"]);
            expect(result.banner).toMatchObject({ clicks: 1, isRecognised: true, tool: "cookie-bar-frame" });

            const afterClick = at(snapshots, 1);

            expect(afterClick.cookies.find((cookie) => cookie.name === "cookies-state")?.value).toBe("decline");
            // The consent tool's own cookie is marked, so a rule can leave it out of a comparison.
            expect(afterClick.cookies.find((cookie) => cookie.name === "cmplz_consent_status")).toMatchObject({ belongsToConsentTool: true });
            // The first snapshot is from before the click.
            expect(at(snapshots, 0).cookies.some((cookie) => cookie.name === "cookies-state")).toBe(false);
        }, 90_000);

        it("presses accept", async () => {
            const result = await capture("/banner", "accept");
            const snapshots = snapshotsOf(result);

            expect(result.banner).toMatchObject({ clicks: 1, isRecognised: true });
            expect(at(snapshots, 1).cookies.find((cookie) => cookie.name === "cookies-state")?.value).toBe("accept");
        }, 90_000);

        it.each(["reject", "accept"] as const)(
            "ends %s as a page that was not read when the click leads to an address robots.txt closes",
            async (state) => {
                const asked: string[] = [];
                const result = await capture("/banner-moves", state, {
                    isDocumentAllowed: async (url) => {
                        asked.push(url);

                        return !url.includes("/privat/");
                    },
                });

                // The state stops at the click: it does not read the browser's error page and does not go on to a reload that asks for the closed address again.
                expect(asked.filter((url) => url.includes("/privat/"))).toHaveLength(1);
                expect(result.capture).toMatchObject({ reason: "page-not-read", state, status: "not-tested" });
            },
            90_000,
        );

        it("follows the same click when no test of the file is given", async () => {
            const result = await capture("/banner-moves", "reject");

            expect(result.capture.status).toBe("captured");
            expect(snapshotsOf(result).at(1)?.url).toContain("/privat/");
        }, 90_000);

        it("reports a page without a banner as not tested for the banner, never as an empty capture", async () => {
            const result = await capture("/plain", "reject");

            expect(result.capture).toStrictEqual({ reason: "banner-not-recognised", state: "reject", status: "not-tested" });
            expect(result.banner.isRecognised).toBe(false);
        }, 60_000);
    });

    describe("state gpc", () => {
        it("sends the signal as a header and as a property of the navigator, and clicks nothing", async () => {
            const gpc = snapshotsOf(await capture("/echo", "gpc"));
            const none = snapshotsOf(await capture("/echo", "none"));

            expect(gpc.map((snapshot) => snapshot.phase)).toStrictEqual(["first-load", "after-reload"]);
            expect(at(gpc, 0).html).toContain("header:1 navigator:true");
            expect(at(gpc, 1).html).toContain("header:1 navigator:true");
            expect(at(none, 0).html).toContain("header:none");

            const withBanner = snapshotsOf(await capture("/banner", "gpc"));

            expect(at(withBanner, 1).cookies.some((cookie) => cookie.name === "cookies-state")).toBe(false);
            expect(at(withBanner, 1).buttons.some((button) => button.text === "Accept")).toBe(true);
        }, 90_000);

        it("sends the browser's own user agent", async () => {
            const own = await chromium.launch({ ...(chromiumPath && { executablePath: chromiumPath }), headless: true });
            const context = await own.newContext();
            const page = await context.newPage();
            const expected = await page.evaluate(() => navigator.userAgent);

            await own.close();

            const seen: string[] = [];
            const spy = createServer((request, response) => {
                seen.push(String(request.headers["user-agent"]));
                response.writeHead(200, { "Content-Type": "text/html" }).end(PLAIN);
            });

            await new Promise<void>((resolve) => {
                spy.listen(0, "127.0.0.1", resolve);
            });

            const address = spy.address();
            const port = address && typeof address !== "string" ? address.port : 0;

            try {
                await captureState(
                    `http://127.0.0.1:${String(port)}/`,
                    "none",
                    dependencies({
                        createDriver: () => {
                            return {
                                accept: async () => {
                                    return { done: false };
                                },
                                detect: async () => {
                                    return { recognised: false, visible: false };
                                },
                                reject: async () => {
                                    return { done: false };
                                },
                            };
                        },
                    }),
                );
            } finally {
                await new Promise<void>((resolve) => {
                    spy.close(() => {
                        resolve();
                    });
                });
            }

            expect(seen.length).toBeGreaterThan(0);
            expect(seen[0]).toBe(expected);
        }, 60_000);
    });

    describe("what the page shows to a visitor", () => {
        it("sees a banner cover the page and tests whether the legal links can be reached", async () => {
            const first = at(snapshotsOf(await capture("/cover", "none")), 0);

            expect(first.bannerCoversViewport).toBe(true);
            expect(first.links.find((link) => link.href.endsWith("/impressum"))).toMatchObject({ isReachable: false });
            expect(first.links.find((link) => link.href.endsWith("/datenschutz"))).toMatchObject({ isReachable: true });
            // A link that is not a legal link is not tested.
            expect(first.links.find((link) => link.href.endsWith("/other"))?.isReachable).toBeUndefined();
        }, 60_000);

        it("does not abort fonts, and keeps the cookie a font response sets", async () => {
            const snapshots = snapshotsOf(await capture("/fonts", "none"));
            const font = allRequests(snapshots).find((request) => request.resourceType === "font");

            expect(font).toMatchObject({ aborted: false, status: 200 });
            expect(at(snapshots, 0).cookies.some((cookie) => cookie.name === "fontcookie")).toBe(true);
        }, 60_000);

        it("follows a frame of another site and records its requests as made", async () => {
            const snapshots = snapshotsOf(await capture("/iframe", "none"));
            const frame = allRequests(snapshots).find((request) => request.url.endsWith("/plain"));

            expect(frame).toMatchObject({ aborted: false, host: "localhost", party: "third", status: 200 });
        }, 60_000);

        it("asks for German, in the header and in the language of the navigator", async () => {
            const first = at(snapshotsOf(await capture("/language", "none")), 0);

            // Exact values: a browser that only follows the language of the machine adds `en-US` behind German, or asks for English.
            expect(first.html).toContain("header:de-DE navigator:de-DE");
        }, 60_000);

        it("reports a bot challenge page as not tested", async () => {
            const result = await capture("/challenge", "none");

            expect(result.capture).toStrictEqual({ reason: "challenge-page", state: "none", status: "not-tested" });
        }, 60_000);
    });

    describe("the public-address guard", () => {
        it("refuses an address on this machine by default", async () => {
            const result = await captureState(`${origin}/plain`, "none", { loadSettleMs: 100, settleMs: 100, source });

            expect(result.capture).toStrictEqual({ reason: "blocked", state: "none", status: "not-tested" });
        }, 60_000);

        it.each([
            ["without refusing frames", false],
            ["with frames refused", true],
        ])(
            "captures a page whose frame points to a private address, %s, and notes the frame as refused",
            async (_name, refuseFrames) => {
                const result = await capture("/frame-private", "none", { refuseFrames });
                const requests = allRequests(snapshotsOf(result));

                expect(result.capture.status).toBe("captured");
                expect(requests.find((request) => request.host === "10.255.255.7")).toMatchObject({ aborted: true });
            },
            60_000,
        );

        it("calls a page that is slow to load slow, not blocked, when only its frame was refused", async () => {
            const result = await capture("/frame-private-slow", "none");

            expect(result.capture.status).toBe("captured");
        }, 120_000);

        it("refuses an image, a popup, a redirect hop and a WebSocket to a private address, and records them as aborted", async () => {
            const result = await capture("/private", "none");
            const requests = allRequests(snapshotsOf(result));
            const refused = (host: string) => requests.find((request) => request.host === host);

            expect(refused("10.255.255.8")).toMatchObject({ aborted: true, resourceType: "image" });
            expect(refused("10.255.255.9")).toMatchObject({ aborted: true });
            expect(refused("10.255.255.2")).toMatchObject({ aborted: true });
            expect(refused("10.255.255.3")).toMatchObject({ aborted: true, resourceType: "websocket" });
            // The page that was asked for loaded as usual.
            expect(requests.find((request) => request.resourceType === "document")).toMatchObject({ aborted: false, status: 200 });
        }, 60_000);
    });

    describe("a redirect to a host the guard refuses", () => {
        const leaks = async (path: string, overrides: CaptureDeps = {}): Promise<string[]> => {
            canary.hits = [];
            selfHits.count = 0;
            await capture(path, "none", overrides);
            // A request that got past the guard may still be on its way when the capture ends.
            await new Promise((resolve) => {
                setTimeout(resolve, 800);
            });

            return canary.hits;
        };

        it("never reaches the canary from a popup that opens the page's own address, and never loads the popup", async () => {
            await expect(leaks("/self")).resolves.toStrictEqual([]);
            // Two loads of the page itself, and no third request: the popups were refused before they reached the server.
            expect(selfHits.count).toBe(2);
        }, 90_000);

        it("never reaches the canary from a redirect of a document in a frame of another site", async () => {
            await expect(leaks("/frame-redirect")).resolves.toStrictEqual([]);
        }, 90_000);

        // Measured: without `refuseFrames`, a redirect of an image inside a frame of another site reaches the canary, because the
        // protocol session of the page does not see that frame. The option closes the gap.
        it("never reaches the canary from a redirect of an image in a frame of another site when frames are refused", async () => {
            await expect(leaks("/frame-image", { refuseFrames: true })).resolves.toStrictEqual([]);
        }, 90_000);

        it("never reaches the canary from a redirect of a request a worker makes", async () => {
            await expect(leaks("/worker")).resolves.toStrictEqual([]);
        }, 90_000);

        it("never reaches the canary from a WebSocket that a worker opens", async () => {
            await expect(leaks("/worker-ws")).resolves.toStrictEqual([]);
        }, 90_000);
    });

    // The protocol control holds every worker before it runs. "Without the script layer" shows it needs nothing of the page's JavaScript.
    describe.each([
        ["without the script layer", true],
        ["with both layers", false],
    ])("a worker that tries a WebSocket and a fetch to a host the guard refuses, %s", (_layers, withoutScriptLayer) => {
        it.each([
            ["a dedicated worker from a script", "/worker-plain"],
            ["a worker from a blob: address", "/worker-blob"],
            ["a worker from a data: address", "/worker-data"],
            ["a worker from the constructor of a frame the page made", "/worker-frame"],
            ["a shared worker", "/worker-shared"],
        ])(
            "stops %s, and still captures the page",
            async (_name, path) => {
                canary.hits = [];

                const result = await capture(path, "none", { withoutScriptLayer });
                const first = at(snapshotsOf(result), 0);

                // A request that got past the guard may still be on its way when the capture ends.
                await new Promise((resolve) => {
                    setTimeout(resolve, 800);
                });

                // Layer 6 alone holds the worker while the page is loaded, but when the page is torn down by the reload the browser lets a held
                // worker run its first statements: its `fetch` is refused by layer 2, and a WebSocket it opens is seen by no layer of the protocol
                // (measured, see the README). So without the script layer no HTTP request may arrive; with both layers nothing may.
                const reached = withoutScriptLayer ? canary.hits.filter((hit) => !hit.startsWith("upgrade ")) : canary.hits;

                expect(reached).toStrictEqual([]);
                expect(first.html).toContain("The page itself.");
                expect(first.requests.find((request) => request.resourceType === "document")).toMatchObject({ aborted: false, status: 200 });
            },
            90_000,
        );

        // Only a worker whose script has an address that the request log keeps can be seen there; a blob: or data: address is not a web address.
        it.skipIf(!withoutScriptLayer)(
            "records a dedicated worker from a script as a refused request",
            async () => {
                const requests = allRequests(snapshotsOf(await capture("/worker-plain", "none", { withoutScriptLayer })));

                expect(requests.find((request) => request.url.endsWith("/probe.js"))).toMatchObject({ aborted: true });
            },
            90_000,
        );
    });

    it("never reaches the canary from a worker in a frame of another site when frames are refused", async () => {
        canary.hits = [];
        // The frame's document is refused, so the worker it would start never exists.
        await capture("/worker-other-site", "none", { refuseFrames: true });
        await new Promise((resolve) => {
            setTimeout(resolve, 800);
        });

        expect(canary.hits).toStrictEqual([]);
    }, 90_000);

    describe("requests that come while the banner is looked for", () => {
        it("keeps a request made 1.5 seconds after the load in the first-load phase", async () => {
            const first = at(snapshotsOf(await capture("/late", "none")), 0);

            expect(first.requests.find((request) => request.url.endsWith("/late.json"))).toMatchObject({ phase: "first-load", status: 200 });
        }, 60_000);
    });

    describe("sessions and the deadline", () => {
        it("closes the browser when the budget runs out and reports the state as not tested", async () => {
            const started = Date.now();
            const before = track.length;
            const result = await capture("/plain", "none", {
                budgetMs: 12_000,
                createDriver: () => {
                    return {
                        accept: async () => {
                            return { done: false };
                        },
                        detect: () =>
                            new Promise(() => {
                                // Never answers: the banner check hangs, so only the deadline can end the state.
                            }),
                        reject: async () => {
                            return { done: false };
                        },
                    };
                },
            });

            expect(result.capture).toStrictEqual({ reason: "deadline", state: "none", status: "not-tested" });
            expect(Date.now() - started).toBeLessThan(18_000);
            expect(at(track, before).isConnected()).toBe(false);
        }, 60_000);

        it("gives every state a fresh session: a cookie set in one state is not there in the next", async () => {
            const before = track.length;
            const consent = await captureConsent(`${origin}/banner`, dependencies());

            expect(track.length - before).toBe(4);
            expect(consent.banner).toMatchObject({ acceptClicks: 1, isRecognised: true, rejectClicks: 1, tool: "cookie-bar-frame" });

            const states = [consent.states.none, consent.states.reject, consent.states.accept, consent.states.gpc];

            expect(states.map((entry) => entry.status)).toStrictEqual(["captured", "captured", "captured", "captured"]);

            for (const entry of states) {
                const snapshots = snapshotsOfState(entry);

                expect(at(snapshots, 0).cookies.some((cookie) => cookie.name === "cookies-state")).toBe(false);
                expect(snapshots.every((snapshot) => snapshot.state === entry.state)).toBe(true);
            }
        }, 180_000);
    });
});
