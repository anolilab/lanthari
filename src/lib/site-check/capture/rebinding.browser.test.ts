import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";

import type { Browser } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { CONTEXT_OPTIONS, guardedPage, loadDocument, openBrowser } from "@/lib/site-check/capture/browser-session";
import type { CaptureDeps } from "@/lib/site-check/capture/capture-state";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { createRequestGuard } from "@/lib/site-check/capture/guard";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";

/**
 * A host the check judged public but that the browser reaches on this machine: the case of a name whose DNS server answers
 * differently the second time. The guard's resolver says `rebind.test` is public; Chromium is told to map it to the loopback
 * address, as a second answer of the name's own DNS server would. Nothing here touches a real site.
 *
 * What these tests show is what the check does with such a page: it does not use it. They also show what it cannot do: the
 * server below is reached (`hits`), because the address is known only after the connection was made.
 */

const chromiumPath = findLocalBrowser();

const PUBLIC_ANSWER = async (): Promise<{ address: string }[]> => [{ address: "93.184.216.34" }];

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page</title></head><body><h1>Page</h1><p>Some text.</p></body></html>`;

describe.skipIf(!chromiumPath)("a page that a public name led to an address that is not public", () => {
    let server: Server;
    let server6: Server;
    let port: number;
    let port6: number;
    let source: BrowserSource;
    let track: Browser[];
    const hits: string[] = [];

    const serve = (request: IncomingMessage, response: ServerResponse): void => {
        const path = request.url ?? "";

        hits.push(`${request.headers.host ?? ""}${path}`);

        if (path === "/with-image") {
            response
                .writeHead(200, { "Content-Type": "text/html" })
                .end(
                    `<!doctype html><html lang="en"><head><title>Image</title></head><body><p>Text.</p><img src="http://rebind.test:${String(port)}/pixel.gif" alt=""></body></html>`,
                );

            return;
        }

        // Busy after the load, as a page with trackers or a poll is: every request is of the page's own host, all of them from an address the guard lets through.
        if (path === "/busy") {
            response
                .writeHead(200, { "Content-Type": "text/html" })
                .end(
                    `<!doctype html><html lang="en"><head><title>Busy</title></head><body><p>Text.</p><script>setInterval(function(){fetch("/tick").catch(function(){})},5)</script></body></html>`,
                );

            return;
        }

        // Quiet at the load; later a script asks a host that the guard calls public and the browser reaches on this machine.
        if (path === "/late") {
            response
                .writeHead(200, { "Content-Type": "text/html" })
                .end(
                    `<!doctype html><html lang="en"><head><title>Late</title></head><body><p>Text.</p><script>setTimeout(function(){fetch("http://rebind.test:${String(port)}/tick",{mode:"no-cors"}).catch(function(){})},1200)</script></body></html>`,
                );

            return;
        }

        if (path === "/pixel.gif") {
            response.writeHead(200, { "Content-Type": "image/gif" }).end(Buffer.from("R0lGODlhAQABAAAAACw=", "base64"));

            return;
        }

        response.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
    };

    const deps = (overrides: CaptureDeps = {}): CaptureDeps => {
        return { budgetMs: 60_000, loadSettleMs: 200, resolve: PUBLIC_ANSWER, settleMs: 200, source, ...overrides };
    };

    beforeAll(async () => {
        // The check refuses only when it is told to; these tests are about what it does then. The default, which counts and uses the page, has its own test below.
        for (const name of ["ALL_PROXY", "all_proxy", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) {
            vi.stubEnv(name, "");
        }

        vi.stubEnv("ENGINE_PEER_CHECK", "enforce");
        track = [];
        server = createServer(serve);
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        port = address.port;

        server6 = createServer(serve);
        await new Promise<void>((resolve) => {
            server6.listen(0, "::1", resolve);
        });

        const address6 = server6.address();

        if (!address6 || typeof address6 === "string") {
            throw new Error("The IPv6 test server has no port.");
        }

        port6 = address6.port;

        const opened = createBrowserSource({
            env: {},
            findBrowser: () => chromiumPath,
            isProd: false,
            launch: async (executablePath, timeout) =>
                chromium.launch({ args: ["--host-resolver-rules=MAP rebind.test 127.0.0.1, MAP rebind6.test [::1]"], executablePath, headless: true, timeout }),
            timeoutMs: 25_000,
        });

        source = {
            open: async () => {
                const browser = await opened.open();

                track.push(browser);

                return browser;
            },
        };
    }, 30_000);

    afterAll(async () => {
        vi.unstubAllEnvs();
        await Promise.allSettled(track.map((browser) => browser.close()));
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
        await new Promise<void>((resolve) => {
            server6.close(() => {
                resolve();
            });
        });
    });

    const countsOf = async (work: () => Promise<unknown>): Promise<Record<string, number>> => {
        const timeline = createTimeline();

        await withTimeline(timeline, work);

        return timeline.read().counts;
    };

    it("is not used by a consent state: the state is blocked, once counted, and the page was reached all the same", async () => {
        hits.length = 0;

        let result: Awaited<ReturnType<typeof captureState>> | undefined;
        const counts = await countsOf(async () => {
            result = await captureState(`http://rebind.test:${String(port)}/page`, "none", deps());
        });

        expect(result?.capture).toStrictEqual({ reason: "address-not-public", state: "none", status: "not-tested" });
        expect(counts["engine-pin-violation"]).toBe(1);
        // The check detects this; it does not prevent the request.
        expect(hits.some((hit) => hit.startsWith(`rebind.test:${String(port)}/page`))).toBe(true);
    }, 60_000);

    it("is not used when the address is an IPv6 one, which the browser names in brackets", async () => {
        const result = await captureState(`http://rebind6.test:${String(port6)}/page`, "none", deps());

        expect(result.capture).toStrictEqual({ reason: "address-not-public", state: "none", status: "not-tested" });
    }, 60_000);

    it("is not requested at all when robots.txt closes it, and says it was not read, not that the address was refused", async () => {
        hits.length = 0;

        const result = await captureState(`http://rebind.test:${String(port)}/page`, "none", deps({ isDocumentAllowed: async () => false }));

        expect(result.capture).toStrictEqual({ reason: "page-not-read", state: "none", status: "not-tested" });
        expect(hits).toStrictEqual([]);
    }, 60_000);

    it("is not used when only an image of the page came from there", async () => {
        const result = await captureState(`http://127.0.0.1:${String(port)}/with-image`, "none", deps({ allow: (hostname) => hostname === "127.0.0.1" }));

        expect(result.capture).toStrictEqual({ reason: "address-not-public", state: "none", status: "not-tested" });
    }, 60_000);

    it("is not read by the steps that load a page with loadDocument", async () => {
        const browser = await openBrowser(source);

        if (browser === undefined) {
            throw new Error("no browser");
        }

        const context = await browser.newContext(CONTEXT_OPTIONS);
        const check = createRequestGuard({ resolve: PUBLIC_ANSWER });
        const { guarded, refusal } = await guardedPage(context, check);
        const loaded = await loadDocument(guarded, refusal, `http://rebind.test:${String(port)}/page`, 20_000);

        expect(loaded).toBe("address-not-public");
        await context.close();
    }, 60_000);

    it("is not refused for a page that keeps asking its own host after the load: a response that comes while a read waits is not a missing answer", async () => {
        const result = await captureState(`http://127.0.0.1:${String(port)}/busy`, "none", deps({ allow: (hostname) => hostname === "127.0.0.1" }));

        expect(result.capture.status).toBe("captured");
    }, 60_000);

    it("drops what a page showed when a response from a non-public address came after the load was judged", async () => {
        const browser = await openBrowser(source);

        if (browser === undefined) {
            throw new Error("no browser");
        }

        const context = await browser.newContext(CONTEXT_OPTIONS);
        const check = createRequestGuard({ allow: (hostname) => hostname === "127.0.0.1", resolve: PUBLIC_ANSWER });
        const { guarded, refusal } = await guardedPage(context, check);
        const loaded = await loadDocument(guarded, refusal, `http://127.0.0.1:${String(port)}/late`, 20_000);

        // Judged once, at the load: the page is fine.
        expect(typeof loaded).toBe("object");
        await expect(guarded.peerRefusal()).resolves.toBeUndefined();

        // The script's request goes out 1.2 seconds after the load: wait for the refusal it earns, not for a fixed time.
        await vi.waitFor(async () => expect(await guarded.peerRefusal()).toBe("address-not-public"), { interval: 100, timeout: 20_000 });
        await context.close();
    }, 60_000);

    it("is used as before when the check only counts, which is the default: the state is captured and the violation is counted", async () => {
        vi.stubEnv("ENGINE_PEER_CHECK", "");

        let result: Awaited<ReturnType<typeof captureState>> | undefined;
        const counts = await countsOf(async () => {
            result = await captureState(`http://rebind.test:${String(port)}/page`, "none", deps());
        });

        vi.stubEnv("ENGINE_PEER_CHECK", "enforce");
        expect(result?.capture.status).toBe("captured");
        expect(counts["engine-pin-violation"]).toBe(1);
    }, 60_000);

    it("is left as it was when the host is let through by name, as a test that serves a page from this machine does", async () => {
        const result = await captureState(`http://127.0.0.1:${String(port)}/page`, "none", deps({ allow: (hostname) => hostname === "127.0.0.1" }));

        expect(result.capture.status).toBe("captured");
    }, 60_000);

    it("is left as it was for a loadDocument page whose host the caller lets through by name", async () => {
        const browser = await openBrowser(source);

        if (browser === undefined) {
            throw new Error("no browser");
        }

        const context = await browser.newContext(CONTEXT_OPTIONS);
        const check = createRequestGuard({ allow: (hostname) => hostname === "rebind.test", resolve: PUBLIC_ANSWER });
        const { guarded, refusal } = await guardedPage(context, check);
        const loaded = await loadDocument(guarded, refusal, `http://rebind.test:${String(port)}/page`, 20_000);

        expect(typeof loaded).toBe("object");
        await context.close();
    }, 60_000);
});
