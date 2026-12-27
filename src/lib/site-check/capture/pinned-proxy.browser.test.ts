import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import { connect, Socket } from "node:net";

import type { Browser } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { CONTEXT_OPTIONS, guardedPage, loadDocument, openBrowser } from "@/lib/site-check/capture/browser-session";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { createRequestGuard } from "@/lib/site-check/capture/guard";
import { reportPinRefused, setPinnedProxyProvider } from "@/lib/site-check/capture/pinning";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";
import type { Dial, PinnedProxyPool, ProxyRefusal } from "@/server/pinned-proxy";
import { createPinnedProxyPool } from "@/server/pinned-proxy";

/**
 * The gap the pinning proxy closes, shown with no network. The guard judges a host by asking DNS once; the browser then looks the name up for itself. Here the guard's resolver says
 * `rebind.test` is public the first time it is asked and Chromium reaches it on this machine (`--host-resolver-rules`, as a second answer of the name's own DNS server would). Without the
 * proxy the canary server, which stands for a service on this machine's loopback, gets a connection. With the proxy there is no lookup of the browser's own: the proxy asks the same
 * resolver again, gets the loopback answer and refuses, so the canary gets nothing and the step ends `blocked`.
 *
 * Nothing leaves this machine. The proxy's dial goes to a seam: the address a public-looking name resolves to is mapped to a local fixture server, any other address fails, and what was
 * dialled is recorded. The same `--host-resolver-rules` is on the browser in every case, so the cases differ only by the proxy; behind the proxy it has no effect (the name goes to the proxy).
 */

const chromiumPath = findLocalBrowser();

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page</title></head><body><h1>Page</h1><p>Some text.</p></body></html>`;
/** What the guard's resolver answers for `rebind.test` the first time, and what the proxy's lookup answers the next. */
const FIRST_ANSWER = "93.184.216.34";
/** What `public.test` always resolves to, and the one address the dial seam connects (to the fixture server). */
const FIXTURE_ADDRESS = "93.184.216.35";
const PROXY_VARIABLES = ["ALL_PROXY", "all_proxy", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"];

// The reference workflow sets this: a missing browser fails the run there, so these tests cannot pass by having run nothing.
it.runIf(process.env["REFERENCE_REQUIRE_BROWSER"] === "1")("has a browser to run the pinning proxy's tests on", () => {
    expect(chromiumPath).toBeDefined();
});

describe.skipIf(!chromiumPath)("a name that the guard judged public and the browser reaches on this machine", () => {
    let canary: Server;
    let canaryPort: number;
    let canaryConnections = 0;
    let fixture: Server;
    let fixturePort: number;
    let pool: PinnedProxyPool | undefined;
    let dials: string[];
    let refusals: ProxyRefusal[];
    let calls: Record<string, number>;
    let track: Browser[];

    const listen = async (server: Server): Promise<number> => {
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        return address.port;
    };

    const close = async (server: Server): Promise<void> =>
        new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
            server.closeAllConnections();
        });

    /**
     * What a host's DNS server says. `rebind.test` is the rebinding name: the guard asks first and is told a public address (`FIRST_ANSWER`); every later lookup, which is the
     * browser's own or the proxy's, is told loopback. `public.test` and `hints.test` are always public; every other name does not exist (a browser's own background hosts included).
     * The two functions below differ only in who is asking, because the order in which the browser's early connection and the guard's route ask is the browser's to choose.
     */
    const answer = (hostname: string, isGuard: boolean): { address: string }[] => {
        calls[hostname] = (calls[hostname] ?? 0) + 1;

        if (hostname === "rebind.test") {
            return [{ address: isGuard ? FIRST_ANSWER : "127.0.0.1" }];
        }

        if (hostname === "public.test" || hostname === "hints.test" || /^h\d+\.test$/u.test(hostname)) {
            return [{ address: FIXTURE_ADDRESS }];
        }

        throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    };
    const resolve = async (hostname: string): Promise<{ address: string }[]> => answer(hostname, true);

    const dial: Dial = (address, port) => {
        dials.push(`${address}:${String(port)}`);

        if (address === FIXTURE_ADDRESS) {
            return connect({ host: "127.0.0.1", port: fixturePort });
        }

        // Never a real connection: a failed one.
        const failed = new Socket();

        setImmediate(() => {
            failed.destroy(new Error("not dialled"));
        });

        return failed;
    };

    const sourceOf = (isPinned: boolean): BrowserSource => {
        const opened = createBrowserSource({
            env: isPinned ? { ENGINE_PINNED_PROXY: "1" } : {},
            findBrowser: () => chromiumPath,
            isProd: false,
            // The same rule in every case: it is what a second DNS answer does for the browser. Behind the proxy the name goes to the proxy and the rule is not consulted.
            launch: async (executablePath, timeout, args = []) =>
                chromium.launch({
                    args: [...args, "--host-resolver-rules=MAP rebind.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=http://public.test"],
                    executablePath,
                    headless: true,
                    timeout,
                }),
            timeoutMs: 25_000,
        });

        return {
            open: async () => {
                const browser = await opened.open();

                track.push(browser);

                return browser;
            },
        };
    };

    const pinned = async (): Promise<BrowserSource> => {
        pool = createPinnedProxyPool({
            dial,
            onRefused: (refusal) => {
                refusals.push({ host: refusal.host, port: refusal.port, reason: refusal.reason });
                reportPinRefused({ host: refusal.host, port: refusal.port, proxyPort: refusal.proxyPort });
            },
            resolve: async (hostname) =>
                answer(hostname, false).map(({ address }) => {
                    return { address, family: address.includes(":") ? 6 : 4 };
                }),
        });

        const running = pool;

        setPinnedProxyProvider(async () => running.acquire());
        vi.stubEnv("ENGINE_PINNED_PROXY", "1");

        return sourceOf(true);
    };

    const deps = (source: BrowserSource): Parameters<typeof captureState>[2] => {
        return { budgetMs: 60_000, loadSettleMs: 200, resolve, settleMs: 200, source };
    };

    beforeAll(async () => {
        for (const name of PROXY_VARIABLES) {
            vi.stubEnv(name, "");
        }

        canary = createServer((_request: IncomingMessage, response: ServerResponse) => {
            response.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
        });
        canary.on("connection", () => {
            canaryConnections += 1;
        });
        canaryPort = await listen(canary);
        fixture = createServer((request: IncomingMessage, response: ServerResponse) => {
            if (request.url === "/hints") {
                // Every kind of hint a page can give the browser about a host: a connection with no request, a lookup with no connection, and two real requests that are not the page's own.
                response
                    .writeHead(200, { "Content-Type": "text/html" })
                    .end(
                        `<!doctype html><html lang="en"><head><title>Hints</title><link rel="preconnect" href="http://rebind.test:${String(canaryPort)}"><link rel="dns-prefetch" href="//rebind.test:${String(canaryPort)}"><link rel="prefetch" href="http://rebind.test:${String(canaryPort)}/x"><link rel="preload" as="fetch" crossorigin href="http://rebind.test:${String(canaryPort)}/y"></head><body><p>Text.</p></body></html>`,
                    );

                return;
            }

            // Holds the answer, so that many connections are open at once.
            if (request.url === "/slow") {
                setTimeout(() => {
                    response.writeHead(200, { "Content-Type": "text/plain" }).end("late");
                }, 1500);

                return;
            }

            response.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
        });
        fixturePort = await listen(fixture);
    }, 30_000);

    afterAll(async () => {
        vi.unstubAllEnvs();
        await close(canary);
        await close(fixture);
    });

    beforeEach(() => {
        canaryConnections = 0;
        dials = [];
        refusals = [];
        calls = {};
        track = [];
    });

    afterEach(async () => {
        setPinnedProxyProvider(undefined);
        vi.stubEnv("ENGINE_PINNED_PROXY", "");
        await Promise.allSettled(track.map(async (browser) => browser.close()));
        await pool?.stop();
        pool = undefined;
    });

    const countsOf = async (work: () => Promise<unknown>): Promise<Record<string, number>> => {
        const timeline = createTimeline();

        await withTimeline(timeline, work);

        return timeline.read().counts;
    };

    it("WITHOUT the proxy: the browser reaches the machine's own server, which is the gap (the page is used; the detective check only counts it)", async () => {
        vi.stubEnv("ENGINE_PEER_CHECK", "");

        const result = await captureState(`http://rebind.test:${String(canaryPort)}/page`, "none", deps(sourceOf(false)));

        expect(result.capture.status).toBe("captured");
        expect(canaryConnections).toBeGreaterThanOrEqual(1);
    }, 60_000);

    // Repeated, because whether the browser's connection or the page's request is seen first is the browser's to decide: the answer must not depend on it.
    it(
        "WITH the proxy: the name is looked up again by the proxy, refused, and the machine's own server gets no connection; the step is blocked",
        { repeats: 15, timeout: 60_000 },
        async () => {
            const source = await pinned();
            let result: Awaited<ReturnType<typeof captureState>> | undefined;
            const counts = await countsOf(async () => {
                result = await captureState(`http://rebind.test:${String(canaryPort)}/page`, "none", deps(source));
            });

            expect(result?.capture).toStrictEqual({ reason: "blocked", state: "none", status: "not-tested" });
            expect(canaryConnections).toBe(0);
            expect(dials.filter((entry) => entry.startsWith("127.") || entry.startsWith("::1"))).toStrictEqual([]);
            expect(refusals).toContainEqual({ host: "rebind.test", port: canaryPort, reason: "address-not-public" });
            expect(counts["engine-pin-refused"]).toBe(1);
            // Two lookups of the same name, the guard's and the proxy's, and only the proxy's connects.
            expect(calls["rebind.test"]).toBeGreaterThanOrEqual(2);
        },
    );

    it("WITH the proxy: the steps that load a page with loadDocument (accessibility, page speed, login) get blocked, not an error", async () => {
        const browser = await openBrowser(await pinned());

        if (browser === undefined) {
            throw new Error("no browser");
        }

        const context = await browser.newContext(CONTEXT_OPTIONS);
        const { guarded, refusal } = await guardedPage(context, createRequestGuard({ resolve }));
        const loaded = await loadDocument(guarded, refusal, `http://rebind.test:${String(canaryPort)}/page`, 20_000);

        expect(loaded).toBe("blocked");
        expect(canaryConnections).toBe(0);
        await context.close();
    }, 60_000);

    it("WITH the proxy: a page of a name that is public still loads, through the address the proxy judged, and the peer check is off by design (it would call every response non-public)", async () => {
        vi.stubEnv("ENGINE_PEER_CHECK", "enforce");

        const source = await pinned();
        const result = await captureState(`http://public.test:80/page`, "none", deps(source));

        expect(result.capture.status).toBe("captured");
        expect(dials).toContain(`${FIXTURE_ADDRESS}:80`);
        expect(refusals).toStrictEqual([]);
        expect(canaryConnections).toBe(0);
    }, 60_000);

    it("WITH the proxy: a page with preconnect, dns-prefetch, prefetch and preload to a rebound name makes no connection to the machine's own server", async () => {
        const source = await pinned();
        const result = await captureState(`http://hints.test:80/hints`, "none", deps(source));

        // Let a hint that would act late act.
        await new Promise((done) => {
            setTimeout(done, 1500);
        });

        expect(result.capture.status).toBe("captured");
        expect(canaryConnections).toBe(0);
        expect(dials.filter((entry) => entry.startsWith("127.") || entry.startsWith("::1"))).toStrictEqual([]);
    }, 60_000);

    it("WITH the proxy: loopback in every form the browser knows reaches the proxy and is refused there, and never the machine's own server (no guard in the way)", async () => {
        const source = await pinned();
        const browser = await source.open();
        const context = await browser.newContext();
        const page = await context.newPage();
        const port = String(canaryPort);
        const proxyPort = pool?.ports()[0];
        const urls = [
            `http://127.0.0.1:${port}/`,
            `http://localhost:${port}/`,
            `http://foo.localhost:${port}/`,
            `http://[::1]:${port}/`,
            `http://[::ffff:7f00:1]:${port}/`,
            `http://2130706433:${port}/`,
            `http://0x7f.1:${port}/`,
            `http://127.0.0.1:${String(proxyPort)}/`,
        ];

        for (const url of urls) {
            // eslint-disable-next-line no-await-in-loop -- one address after the other, so each refusal is its own
            await expect(page.goto(url, { timeout: 8000 })).rejects.toThrow(/net::ERR_SOCKS_CONNECTION_FAILED/);
        }

        const hosts = new Set(refusals.map((refusal) => refusal.host));

        for (const host of ["127.0.0.1", "localhost", "foo.localhost", "::1", "::ffff:7f00:1"]) {
            expect(hosts.has(host), `${host} reached the proxy`).toBe(true);
        }

        expect(refusals).toContainEqual({ host: "127.0.0.1", port: proxyPort, reason: "address-not-public" });
        expect(canaryConnections).toBe(0);
        expect(dials).toStrictEqual([]);
        await context.close();
    }, 90_000);

    it("WITH the proxy: the flags reached the browser (proxy, loopback not bypassed, no QUIC)", async () => {
        const source = await pinned();
        const browser = await source.open();
        const page = await (await browser.newContext()).newPage();

        await page.goto("chrome://version");

        const flags = (await page.locator("#command_line").innerText()).split(/\s+/u);

        expect(flags).toContain(`--proxy-server=socks5://127.0.0.1:${String(pool?.ports()[0])}`);
        expect(flags).toContain("--proxy-bypass-list=<-loopback>");
        expect(flags).toContain("--disable-quic");
        expect(flags).toContain("--webrtc-ip-handling-policy=disable_non_proxied_udp");
    }, 60_000);

    it("WITH the proxy: a page that asks for 300 hosts at once stays inside the proxy's connection limit, and none is dropped", async () => {
        const source = await pinned();
        const browser = await source.open();
        const page = await (await browser.newContext()).newPage();

        await page.goto("about:blank");
        await page.evaluate(async () => {
            await Promise.allSettled(Array.from({ length: 300 }, async (_unused, index) => fetch(`http://h${String(index)}.test/slow`, { mode: "no-cors" })));
        });

        const stats = pool?.stats();

        expect(stats?.dropped).toBe(0);
        expect(stats?.peak).toBeGreaterThan(1);
        expect(stats?.peak).toBeLessThan(384);
    }, 60_000);

    describe("what is UDP", () => {
        /** The datagrams a UDP listener on this machine gets while `work` runs and a moment after: what a connection that went round the proxy would be. */
        const datagramsDuring = async (work: (port: number) => Promise<unknown>): Promise<number> => {
            const socket = createSocket("udp4");
            let count = 0;

            socket.on("message", () => {
                count += 1;
            });
            await new Promise<void>((resolve) => {
                socket.bind(0, "127.0.0.1", resolve);
            });
            await work(socket.address().port);
            await new Promise((done) => {
                setTimeout(done, 500);
            });
            socket.close();

            return count;
        };

        /** From a page of a name the browser treats as a secure context (WebTransport needs one), with neither of them removed by the guard's script: a WebTransport session, or a WebRTC connection with a STUN server, at the listener. */
        const reach = async (browser: Browser, url: string, kind: "webrtc" | "webtransport", port: number): Promise<string> => {
            const page = await (await browser.newContext()).newPage();

            await page.goto(url);

            return page.evaluate(
                async ([what, udp]) => {
                    if (what === "webtransport") {
                        try {
                            const session = new WebTransport(`https://127.0.0.1:${String(udp)}/`);

                            await Promise.race([
                                session.ready,
                                new Promise((_resolve, reject) => {
                                    setTimeout(reject, 2000, new Error("no answer"));
                                }),
                            ]);

                            return "ready";
                        } catch (error) {
                            return error instanceof Error ? error.name : "failed";
                        }
                    }

                    const connection = new RTCPeerConnection({ iceServers: [{ urls: `stun:127.0.0.1:${String(udp)}` }] });

                    connection.createDataChannel("probe");
                    await connection.setLocalDescription(await connection.createOffer());
                    await new Promise((done) => {
                        setTimeout(done, 2000);
                    });
                    connection.close();

                    return "gathered";
                },
                [kind, port] as const,
            );
        };

        it.each(["webtransport", "webrtc"] as const)(
            "WITH the proxy: a %s connection sends no datagram to this machine",
            async (kind) => {
                const source = await pinned();
                const browser = await source.open();
                const datagrams = await datagramsDuring(async (port) => reach(browser, "http://public.test/", kind, port));

                expect(datagrams).toBe(0);
            },
            60_000,
        );

        it.each(["webtransport", "webrtc"] as const)(
            "WITHOUT the proxy and its flags: a %s connection does send datagrams, so the test above can fail",
            async (kind) => {
                const browser = await chromium.launch({
                    args: [
                        `--host-resolver-rules=MAP public.test 127.0.0.1`,
                        `--unsafely-treat-insecure-origin-as-secure=http://public.test:${String(fixturePort)}`,
                    ],
                    ...(chromiumPath !== undefined && { executablePath: chromiumPath }),
                    headless: true,
                });
                const datagrams = await datagramsDuring(async (port) => reach(browser, `http://public.test:${String(fixturePort)}/`, kind, port));

                await browser.close();
                expect(datagrams).toBeGreaterThan(0);
            },
            60_000,
        );
    });
});
