/* eslint-disable @typescript-eslint/no-unsafe-type-assertion -- fakes of the browser's objects, which are far larger than what the session uses */
import type { Browser, BrowserContext, CDPSession, Frame, Page, Request, Response } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeAll, openBrowser, openGuardedPage, peerCheckModeOf, peerCheckNoteOf, runWithinDeadline } from "@/lib/site-check/capture/browser-session";
import { BrowserUnavailableError } from "@/lib/site-check/capture/browser-source";
import { GuardUnavailableError, isPublicPeer } from "@/lib/site-check/capture/guard";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";

const closing = (name: string, order: string[]) => {
    return {
        close: vi.fn(async () => {
            order.push(name);
        }),
    };
};

describe("closeAll", () => {
    it("closes in the reverse order of opening, and goes on past one that is already gone", async () => {
        const order: string[] = [];
        const gone = {
            close: async () => {
                throw new Error("Target closed");
            },
        };

        await closeAll([closing("browser", order), gone, closing("context", order)]);

        expect(order).toStrictEqual(["context", "browser"]);
    });
});

describe("openBrowser", () => {
    it("is undefined when there is no browser, and throws any other failure", async () => {
        const unavailable = async (): Promise<Browser> => {
            throw new BrowserUnavailableError();
        };
        const broken = async (): Promise<Browser> => {
            throw new Error("boom");
        };

        await expect(openBrowser({ open: unavailable })).resolves.toBeUndefined();
        await expect(openBrowser({ open: broken })).rejects.toThrow("boom");
    });
});

describe("the time a browser takes to start and to close", () => {
    it("is recorded as one launch and one close in the timeline that is active, and not at all without one", async () => {
        const timeline = createTimeline({ rss: () => 0 });
        const browser = { close: async () => {} } as unknown as Browser;
        const work = async () => {
            await openBrowser({ open: async () => browser });

            return runWithinDeadline(
                5000,
                async (register) => {
                    register(closing("browser", []));

                    return "done";
                },
                () => "expired",
            );
        };

        await expect(withTimeline(timeline, work)).resolves.toBe("done");
        await expect(work()).resolves.toBe("done");

        expect(timeline.read().spans.map((span) => span.phase)).toStrictEqual(["browser-launch", "browser-close"]);
    });

    it("records a launch that failed, with the failure passed on", async () => {
        const timeline = createTimeline({ rss: () => 0 });
        const broken = async (): Promise<Browser> => {
            throw new Error("boom");
        };

        await expect(withTimeline(timeline, async () => openBrowser({ open: broken }))).rejects.toThrow("boom");

        expect(timeline.read().spans.map((span) => span.phase)).toStrictEqual(["browser-launch"]);
    });
});

describe("runWithinDeadline", () => {
    it("answers with the work, and closes what it registered, the last opened first", async () => {
        const order: string[] = [];
        const answer = await runWithinDeadline(
            5000,
            async (register) => {
                register(closing("browser", order));
                register(closing("context", order));

                return "done";
            },
            () => "expired",
        );

        expect(answer).toBe("done");
        expect(order).toStrictEqual(["context", "browser"]);
    });

    it("answers with what onExpire says when the time is up, taken before anything is closed, and closes at once what the work registers later", async () => {
        const order: string[] = [];
        const late = closing("late", order);
        const answer = await runWithinDeadline(
            20,
            async (register) => {
                register(closing("browser", order));
                // Longer than the deadline, so the registration comes after the time is up.
                await new Promise((resolve) => {
                    setTimeout(resolve, 80);
                });
                register(late);

                return "done";
            },
            () => {
                order.push("expired");

                return "expired";
            },
        );

        expect(answer).toBe("expired");
        expect(order).toStrictEqual(["expired", "browser"]);

        await vi.waitFor(() => {
            expect(late.close).toHaveBeenCalledTimes(1);
        });
    });

    it("closes what was registered when the work throws, and passes the failure on", async () => {
        const order: string[] = [];
        const attempt = runWithinDeadline(
            5000,
            async (register) => {
                register(closing("browser", order));

                throw new Error("boom");
            },
            () => "expired",
        );

        await expect(attempt).rejects.toThrow("boom");
        expect(order).toStrictEqual(["browser"]);
    });
});

/** A machine that has a proxy set must not change what these tests say. */
const noProxy = (): void => {
    for (const name of ["ALL_PROXY", "all_proxy", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) {
        vi.stubEnv(name, "");
    }
};

describe("openGuardedPage", () => {
    /** A guard that lets every request through and judges the address a response came from as the check does for a host it let through by lookup: public only. */
    const check = Object.assign(async (): Promise<boolean> => true, { isPeerAllowed: (_url: string, address: string) => isPublicPeer(address) });

    interface Seen {
        context: BrowserContext;
        listeners: ((response: Response) => void)[];
        mainFrame: Frame;
        steps: string[];
    }

    /** A context whose steps are written down in order, so the order of the guards can be read from them. */
    const fakeContext = (options: { isProtocolAllowed?: boolean } = {}): Seen => {
        const steps: string[] = [];
        const listeners: ((response: Response) => void)[] = [];
        const mainFrame = {} as unknown as Frame;
        const page = {
            mainFrame: () => mainFrame,
            on: (event: string, listener: (response: Response) => void) => {
                steps.push(`page.on ${event}`);
                listeners.push(listener);
            },
        } as unknown as Page;
        const session = {
            on: vi.fn(),
            send: vi.fn(async () => {
                return { frameTree: { frame: { id: "main" } }, targetInfo: { browserContextId: "c" } };
            }),
        } as unknown as CDPSession;
        const browser = { newBrowserCDPSession: async () => session } as unknown as Browser;
        const context = {
            addInitScript: async () => {
                steps.push("guardContext");
            },
            browser: () => browser,
            newCDPSession: async () => {
                steps.push("guardHops");

                if (options.isProtocolAllowed === false) {
                    throw new Error("not allowed");
                }

                return session;
            },
            newPage: async () => {
                steps.push("newPage");

                return page;
            },
            route: vi.fn(),
            routeWebSocket: vi.fn(),
        } as unknown as BrowserContext;

        return {
            context,
            listeners,
            mainFrame,
            steps,
        };
    };

    const answer = (frame: Frame, status: number, isNavigation = true) =>
        ({
            frame: () => frame,
            request: () => ({ isNavigationRequest: () => isNavigation }) as unknown as Request,
            status: () => status,
        }) as unknown as Response;

    it("puts the context guard on, then the protocol guard, both before anything is loaded", async () => {
        const { context, steps } = fakeContext();

        await openGuardedPage(context, check, { onRefused: vi.fn() });

        expect(steps).toStrictEqual(["newPage", "page.on response", "guardContext", "guardHops"]);
    });

    it("fails closed with GuardUnavailableError when the browser does not allow the protocol controls", async () => {
        const { context } = fakeContext({ isProtocolAllowed: false });

        await expect(openGuardedPage(context, check, { onRefused: vi.fn() })).rejects.toBeInstanceOf(GuardUnavailableError);
    });

    it("keeps the last document of the main frame that was not a redirect, and forgets it on request", async () => {
        const { context, listeners, mainFrame } = fakeContext();
        const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
        const [listener] = listeners;
        const final = answer(mainFrame, 200);

        expect(guarded.mainDocument()).toBeUndefined();

        listener?.(answer(mainFrame, 302));
        listener?.(answer({} as unknown as Frame, 200));
        listener?.(answer(mainFrame, 200, false));

        expect(guarded.mainDocument()).toBeUndefined();

        listener?.(final);

        expect(guarded.mainDocument()).toBe(final);

        guarded.resetMainDocument();

        expect(guarded.mainDocument()).toBeUndefined();
    });
    describe("the address a response came from", () => {
        beforeEach(() => {
            noProxy();
            vi.stubEnv("ENGINE_PEER_CHECK", "enforce");
        });

        afterEach(() => {
            vi.unstubAllEnvs();
        });

        const answerFrom = (frame: Frame, server: { ipAddress: string; port: number } | null, url = "https://example.test/") =>
            ({ ...answer(frame, 200), serverAddr: async () => server, url: () => url }) as unknown as Response;

        const refusedAfter = async (
            server: { ipAddress: string; port: number } | null,
            options: { check?: Parameters<typeof openGuardedPage>[1]; url?: string } = {},
        ) => {
            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, options.check ?? check, { onRefused: vi.fn() });
            const timeline = createTimeline({ rss: () => 0 });

            await withTimeline(timeline, async () => {
                listeners[0]?.(answerFrom(mainFrame, server, options.url));
                await guarded.peerRefusal();
            });

            return { counts: timeline.read().counts, isRefused: (await guarded.peerRefusal()) !== undefined };
        };

        it.each([
            ["a public IPv4 address", { ipAddress: "93.184.216.34", port: 443 }],
            ["a public IPv6 address, bracketed", { ipAddress: "[2606:2800:220:1:248:1893:25c8:1946]", port: 443 }],
            ["no address (a cache or a data document)", null],
        ])("is no violation for %s", async (_name, server) => {
            expect(await refusedAfter(server)).toStrictEqual({ counts: {}, isRefused: false });
        });

        it.each([
            "127.0.0.1",
            "10.0.0.5",
            "169.254.169.254",
            "192.168.1.1",
            "0.0.0.0",
            "[::1]",
            "::1",
            "[fd00::1]",
            "[fe80::1%eth0]",
            "[::ffff:10.0.0.1]",
            "[::ffff:7f00:1]",
            "[64:ff9b::a00:1]",
        ])("is a violation, counted once, for %s", async (ipAddress) => {
            expect(await refusedAfter({ ipAddress, port: 80 })).toStrictEqual({ counts: { "engine-pin-violation": 1 }, isRefused: true });
        });

        it("counts a page once however many responses came from a non-public address", async () => {
            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
            const timeline = createTimeline({ rss: () => 0 });

            await withTimeline(timeline, async () => {
                for (let index = 0; index < 3; index += 1) {
                    listeners[0]?.(answerFrom(mainFrame, { ipAddress: "127.0.0.1", port: 80 }));
                }

                await guarded.peerRefusal();
            });

            expect(timeline.read().counts).toStrictEqual({ "engine-pin-violation": 1 });
        });

        it("lets an address through that the guard lets through by name, as a test that serves a page from this machine does", async () => {
            const allowed = Object.assign(async () => true, { isPeerAllowed: (url: string) => new URL(url).hostname === "localhost" });

            expect((await refusedAfter({ ipAddress: "127.0.0.1", port: 80 }, { check: allowed, url: "http://localhost:3000/" })).isRefused).toBe(false);
            expect((await refusedAfter({ ipAddress: "127.0.0.1", port: 80 }, { check: allowed, url: "http://other.test/" })).isRefused).toBe(true);
        });

        it("refuses the page when the browser does not answer in time: an answer that did not come is not a pass", async () => {
            vi.useFakeTimers();

            try {
                const { context, listeners, mainFrame } = fakeContext();
                const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
                const timeline = createTimeline({ rss: () => 0 });

                await withTimeline(timeline, async () => {
                    listeners[0]?.({
                        ...answer(mainFrame, 200),
                        serverAddr: async () => new Promise<never>(() => {}),
                        url: () => "https://example.test/",
                    } as unknown as Response);

                    const waited = guarded.peerRefusal();

                    await vi.advanceTimersByTimeAsync(3100);
                    await expect(waited).resolves.toBe("address-unverified");
                });

                await expect(guarded.peerRefusal()).resolves.toBeDefined();
                expect(timeline.read().counts).toStrictEqual({ "engine-pin-unverified": 1 });
            } finally {
                vi.useRealTimers();
            }
        });

        it("does not refuse the page for a response that came during the wait and has not been answered yet: it is the next call's to judge", async () => {
            vi.useFakeTimers();

            try {
                const { context, listeners, mainFrame } = fakeContext();
                const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
                let release: (() => void) | undefined;
                const early = {
                    ...answer(mainFrame, 200),
                    serverAddr: async () => ({ ipAddress: "93.184.216.34", port: 443 }),
                    url: () => "https://example.test/",
                } as unknown as Response;
                const late = {
                    ...answer(mainFrame, 200),
                    serverAddr: async () =>
                        new Promise<{ ipAddress: string; port: number }>((resolve) => {
                            release = () => {
                                resolve({ ipAddress: "93.184.216.34", port: 443 });
                            };
                        }),
                    url: () => "https://example.test/late",
                } as unknown as Response;

                listeners[0]?.(early);

                const waited = guarded.peerRefusal();

                // A response that comes while the call waits has its question in flight when the call's own are done.
                listeners[0]?.(late);
                await vi.advanceTimersByTimeAsync(10);

                // The late response is not a missing answer of this call.
                await expect(waited).resolves.toBeUndefined();

                release?.();

                await expect(guarded.peerRefusal()).resolves.toBeUndefined();
            } finally {
                vi.useRealTimers();
            }
        });

        it("refuses a page whose verdict flips after the first judgement: a late response from a non-public address drops what the page showed", async () => {
            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });

            listeners[0]?.({ ...answerFrom(mainFrame, { ipAddress: "93.184.216.34", port: 443 }) });
            await expect(guarded.peerRefusal()).resolves.toBeUndefined();

            listeners[0]?.({ ...answerFrom(mainFrame, { ipAddress: "10.0.0.5", port: 80 }, "https://other.example.test/late") });

            await expect(guarded.peerRefusal()).resolves.toBe("address-not-public");
            // It stays refused: a later public response does not undo it.
            listeners[0]?.({ ...answerFrom(mainFrame, { ipAddress: "93.184.216.34", port: 443 }) });
            await expect(guarded.peerRefusal()).resolves.toBe("address-not-public");
        });

        it.each(["protocol error", "Frame was detached", "Target closed"])(
            "refuses the page when the question fails (%s), whatever the cause, and does not throw: a script can ask for an address and close the page",
            async (message) => {
                const { context, listeners, mainFrame } = fakeContext();
                const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
                const timeline = createTimeline({ rss: () => 0 });

                await withTimeline(timeline, async () => {
                    listeners[0]?.({
                        ...answer(mainFrame, 200),
                        serverAddr: async () => {
                            throw new Error(message);
                        },
                        url: () => "https://example.test/",
                    } as unknown as Response);
                    await expect(guarded.peerRefusal()).resolves.toBe("address-unverified");
                });

                expect(timeline.read().counts).toStrictEqual({ "engine-pin-unverified": 1 });
            },
        );

        it("says the address is not public, not that it was unverified, when both happened", async () => {
            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });

            listeners[0]?.({
                ...answer(mainFrame, 200),
                serverAddr: async () => {
                    throw new Error("protocol error");
                },
                url: () => "https://example.test/",
            } as unknown as Response);
            listeners[0]?.(answerFrom(mainFrame, { ipAddress: "10.0.0.5", port: 80 }));
            await guarded.peerRefusal();

            await expect(guarded.peerRefusal()).resolves.toBe("address-not-public");
        });

        it("waits for a silent response once: the next call does not wait for it again", async () => {
            vi.useFakeTimers();

            try {
                const { context, listeners, mainFrame } = fakeContext();
                const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });

                listeners[0]?.({
                    ...answer(mainFrame, 200),
                    serverAddr: async () => new Promise<never>(() => {}),
                    url: () => "https://example.test/",
                } as unknown as Response);

                const first = guarded.peerRefusal();

                await vi.advanceTimersByTimeAsync(3100);
                await first;

                let isDone = false;

                void guarded.peerRefusal().then(() => {
                    isDone = true;
                });
                await vi.advanceTimersByTimeAsync(0);

                expect(isDone).toBe(true);
            } finally {
                vi.useRealTimers();
            }
        });
    });
    describe("the mode of the address check (ENGINE_PEER_CHECK)", () => {
        beforeEach(() => {
            noProxy();
        });

        afterEach(() => {
            vi.unstubAllEnvs();
        });

        const rebound = (frame: Frame, address = "10.0.0.5") =>
            ({ ...answer(frame, 200), serverAddr: async () => ({ ipAddress: address, port: 80 }), url: () => "https://example.test/" }) as unknown as Response;

        it.each([
            ["is count when it is not set", {}, "count"],
            ["is count for a value it does not know", { ENGINE_PEER_CHECK: "yes" }, "count"],
            ["is enforce", { ENGINE_PEER_CHECK: "enforce" }, "enforce"],
            ["is enforce in any case, with spaces round it", { ENGINE_PEER_CHECK: " Enforce " }, "enforce"],
            ["is off", { ENGINE_PEER_CHECK: "off" }, "off"],
            [
                "is off behind a proxy, whatever the value: the peer is then the proxy",
                { ENGINE_PEER_CHECK: "enforce", HTTPS_PROXY: "http://127.0.0.1:3128" },
                "off",
            ],
            ["is off behind a proxy set in lower case", { all_proxy: "socks5://127.0.0.1:1080" }, "off"],
            ["ignores an empty proxy variable", { ENGINE_PEER_CHECK: "enforce", HTTP_PROXY: "" }, "enforce"],
            [
                "is off while the pinning proxy is on, whatever the value: the peer is then the proxy",
                { ENGINE_PEER_CHECK: "enforce", ENGINE_PINNED_PROXY: "1" },
                "off",
            ],
            ["is as configured while pinning is off", { ENGINE_PEER_CHECK: "enforce", ENGINE_PINNED_PROXY: "0" }, "enforce"],
            ["is as configured with pinning not set", { ENGINE_PEER_CHECK: "count" }, "count"],
        ])("%s", (_name, env, expected) => {
            expect(peerCheckModeOf(env)).toBe(expected);
        });

        it.each([
            ["names the mode when nothing is set", {}, "engine peer check: count"],
            ["names enforce", { ENGINE_PEER_CHECK: "enforce" }, "engine peer check: enforce"],
            [
                "says a proxy variable switched it off, and what was asked, without the proxy's value",
                { ENGINE_PEER_CHECK: "enforce", HTTPS_PROXY: "http://user:secret@proxy.test:3128" },
                "engine peer check: off, because a proxy variable is set (ENGINE_PEER_CHECK=enforce is not applied)",
            ],
            [
                "adds that a remote browser does not use the proxy",
                { BROWSER_WS_ENDPOINT: "wss://browser.test/?token=secret", ENGINE_PEER_CHECK: "enforce", http_proxy: "http://proxy.test:3128" },
                "engine peer check: off, because a proxy variable is set (ENGINE_PEER_CHECK=enforce is not applied); the browser is remote and its connections do not go through the engine's proxy",
            ],
            [
                "says the pinning proxy switched it off, and what was asked",
                { ENGINE_PEER_CHECK: "count", ENGINE_PINNED_PROXY: "1" },
                "engine peer check: off, because the pinning proxy is on (ENGINE_PEER_CHECK=count is not applied)",
            ],
            [
                "says both causes when a proxy variable is set as well",
                { ENGINE_PINNED_PROXY: "1", HTTP_PROXY: "http://proxy.test:3128" },
                "engine peer check: off, because the pinning proxy is on and a proxy variable is set",
            ],
            [
                "says a remote browser cannot be pinned",
                { BROWSER_WS_ENDPOINT: "wss://browser.test/?token=secret", ENGINE_PINNED_PROXY: "1" },
                "engine peer check: off, because the pinning proxy is on; the browser is remote, which the pinning proxy cannot pin: browser steps are not tested",
            ],
        ])("the one line about the mode %s", (_name, env, expected) => {
            expect(peerCheckNoteOf(env)).toBe(expected);
        });

        it("enforce refuses the page and counts the violation", async () => {
            vi.stubEnv("ENGINE_PEER_CHECK", "enforce");

            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
            const timeline = createTimeline({ rss: () => 0 });

            await withTimeline(timeline, async () => {
                listeners[0]?.(rebound(mainFrame));
                await guarded.peerRefusal();
            });

            await expect(guarded.peerRefusal()).resolves.toBeDefined();
            expect(timeline.read().counts).toStrictEqual({ "engine-pin-violation": 1 });
        });

        it("count, which is also the default, judges and counts but does not refuse the page, and does not wait for a silent response a second time", async () => {
            vi.stubEnv("ENGINE_PEER_CHECK", "");

            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
            const timeline = createTimeline({ rss: () => 0 });

            await withTimeline(timeline, async () => {
                listeners[0]?.(rebound(mainFrame));
                listeners[0]?.({
                    ...answer(mainFrame, 200),
                    serverAddr: async () => {
                        throw new Error("protocol error");
                    },
                    url: () => "https://example.test/",
                } as unknown as Response);
                await guarded.peerRefusal();
            });

            await expect(guarded.peerRefusal()).resolves.toBeUndefined();
            await expect(guarded.peerRefusal()).resolves.toBeUndefined();
            expect(timeline.read().counts).toStrictEqual({ "engine-pin-unverified": 1, "engine-pin-violation": 1 });
        });

        it("off does not ask the browser for any address, counts nothing and refuses nothing", async () => {
            vi.stubEnv("ENGINE_PEER_CHECK", "off");

            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });
            const timeline = createTimeline({ rss: () => 0 });
            const asked = vi.fn(async () => ({ ipAddress: "10.0.0.5", port: 80 }));

            await withTimeline(timeline, async () => {
                listeners[0]?.({ ...answer(mainFrame, 200), serverAddr: asked, url: () => "https://example.test/" } as unknown as Response);
                await guarded.peerRefusal();
            });

            expect(asked).not.toHaveBeenCalled();
            await expect(guarded.peerRefusal()).resolves.toBeUndefined();
            expect(timeline.read().counts).toStrictEqual({});
        });

        it("off behind a proxy, even when enforce is set", async () => {
            vi.stubEnv("ENGINE_PEER_CHECK", "enforce");
            vi.stubEnv("HTTPS_PROXY", "http://127.0.0.1:3128");

            const { context, listeners, mainFrame } = fakeContext();
            const guarded = await openGuardedPage(context, check, { onRefused: vi.fn() });

            listeners[0]?.(rebound(mainFrame, "127.0.0.1"));
            await guarded.peerRefusal();

            await expect(guarded.peerRefusal()).resolves.toBeUndefined();
        });
    });
});
