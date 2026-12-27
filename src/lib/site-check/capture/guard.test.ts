/* eslint-disable @typescript-eslint/no-unsafe-type-assertion, @typescript-eslint/unbound-method -- fakes of the browser's objects, which are far larger than what the guard uses */
import type { Browser, BrowserContext, CDPSession, Page, Route } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { captureState } from "@/lib/site-check/capture/capture-state";
import type { GuardHooks, GuardOptions } from "@/lib/site-check/capture/guard";
import {
    createRequestGuard,
    guardContext,
    guardHops,
    GuardUnavailableError,
    MAX_HOSTS_PER_GUARD,
    MAX_PAGE_LOADS_PER_ADDRESS,
} from "@/lib/site-check/capture/guard";
import { hostLedger, withHostLedger } from "@/lib/site-check/host-ledger";

const answer = (...addresses: string[]) =>
    vi.fn(async () =>
        addresses.map((address) => {
            return { address };
        }),
    );

const PUBLIC = answer("93.184.216.34");

describe("createRequestGuard and the number of hosts it looks up", () => {
    it("lets a page with hundreds of hosts through, and refuses the hosts past the limit without a lookup", async () => {
        const resolve = vi.fn(PUBLIC);
        const onHostLimit = vi.fn();
        const guard = createRequestGuard({ onHostLimit, resolve });

        for (let index = 0; index < MAX_HOSTS_PER_GUARD; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- one host after the other
            await expect(guard(`https://h${String(index)}.example.test/`)).resolves.toBe(true);
        }

        await expect(guard("https://one-more.example.test/")).resolves.toBe(false);
        await expect(guard("https://h0.example.test/other")).resolves.toBe(true);
        expect(resolve).toHaveBeenCalledTimes(MAX_HOSTS_PER_GUARD);
        expect(onHostLimit).toHaveBeenCalledTimes(1);
    });

    it("does not count a host the policy lets through", async () => {
        const guard = createRequestGuard({ allow: (host) => host === "127.0.0.1", maxHosts: 1, resolve: PUBLIC });

        await expect(guard("http://127.0.0.1:1/")).resolves.toBe(true);
        await expect(guard("https://a.example.test/")).resolves.toBe(true);
        await expect(guard("https://b.example.test/")).resolves.toBe(false);
    });
});

describe("createRequestGuard without an allow option", () => {
    it("lets a public host through", async () => {
        await expect(createRequestGuard({ resolve: PUBLIC })("https://example.test/page")).resolves.toBe(true);
        await expect(createRequestGuard({ resolve: PUBLIC })("http://8.8.8.8/")).resolves.toBe(true);
    });

    it.each([
        "http://127.0.0.1/",
        "http://127.0.0.1:8080/page",
        "http://localhost/",
        "http://[::1]/",
        "http://10.0.0.5/",
        "http://172.16.4.2/",
        "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data/",
        "http://100.64.0.1/",
        "http://0.0.0.0/",
        "http://[::ffff:127.0.0.1]/",
        "https://metadata.google.internal/",
        "https://printer.local/",
    ])("refuses %s, whatever DNS says", async (url) => {
        await expect(createRequestGuard({ resolve: PUBLIC })(url)).resolves.toBe(false);
    });

    it("refuses a public-looking name that resolves to a private address", async () => {
        await expect(createRequestGuard({ resolve: answer("10.0.0.5") })("https://intranet.example.test/")).resolves.toBe(false);
        await expect(createRequestGuard({ resolve: answer("93.184.216.34", "127.0.0.1") })("https://mixed.example.test/")).resolves.toBe(false);
    });

    it("refuses a name that does not resolve", async () => {
        await expect(
            createRequestGuard({
                resolve: async () => {
                    throw new Error("ENOTFOUND");
                },
            })("https://gone.example.test/"),
        ).resolves.toBe(false);
    });

    it("refuses every scheme but http and https, and text that is not an address", async () => {
        const guard = createRequestGuard({ resolve: PUBLIC });

        await expect(guard("ftp://example.test/")).resolves.toBe(false);
        await expect(guard("file:///etc/passwd")).resolves.toBe(false);
        await expect(guard("ws://example.test/")).resolves.toBe(false);
        await expect(guard("not an address")).resolves.toBe(false);
    });
});

describe("a browser that does not allow the protocol sessions", () => {
    const page = { goto: vi.fn(), on: vi.fn() } as unknown as Page;
    const check = async (): Promise<boolean> => true;

    type Handler = (event: unknown) => void;

    /** A session that accepts every command, and keeps the handlers of `Target.attachedToTarget` so a test can attach a worker. */
    const fakeSession = (): { handlers: Handler[]; session: CDPSession } => {
        const handlers: Handler[] = [];
        const session = {
            on: vi.fn((event: string, handler: Handler) => {
                if (event === "Target.attachedToTarget") {
                    handlers.push(handler);
                }
            }),
            send: vi.fn(async (method: string) => (method === "Target.getTargetInfo" ? { targetInfo: { browserContextId: "ctx" } } : {})),
        } as unknown as CDPSession;

        return { handlers, session };
    };

    const contextWith = (parts: { browser?: Browser | null; newCDPSession: () => Promise<CDPSession> }): BrowserContext =>
        ({
            addInitScript: vi.fn(),
            browser: () => parts.browser ?? null,
            close: vi.fn(),
            newCDPSession: parts.newCDPSession,
            newPage: async () => page,
            on: vi.fn(),
            route: vi.fn(),
            routeWebSocket: vi.fn(),
        }) as unknown as BrowserContext;

    const browserWith = (session: CDPSession): Browser => ({ newBrowserCDPSession: async () => session }) as unknown as Browser;

    const rejects = async (): Promise<CDPSession> => {
        throw new Error("Protocol error: wss://provider.test/?token=secret-token is not allowed to open a session");
    };

    it("throws an error that carries nothing of the browser's own message", async () => {
        const attempt = guardHops(contextWith({ newCDPSession: rejects }), page, check, { onRefused: vi.fn() });

        await expect(attempt).rejects.toBeInstanceOf(GuardUnavailableError);
        await expect(attempt).rejects.toHaveProperty("message", expect.not.stringContaining("secret-token"));
    });

    it("asks the page and the browser to hold every worker before it runs", async () => {
        const forPage = fakeSession().session;
        const forBrowser = fakeSession().session;

        await guardHops(contextWith({ browser: browserWith(forBrowser), newCDPSession: async () => forPage }), page, check, { onRefused: vi.fn() });

        for (const session of [forPage, forBrowser]) {
            expect(session.send).toHaveBeenCalledWith(
                "Target.setAutoAttach",
                expect.objectContaining({ autoAttach: true, flatten: true, waitForDebuggerOnStart: true }),
            );
        }
    });

    describe("when a worker attaches", () => {
        const attached = (type: string, browserContextId = "ctx") => {
            return { sessionId: `s-${type}`, targetInfo: { browserContextId, targetId: `t-${type}`, type, url: "https://example.test/w.js" } };
        };

        const setup = async () => {
            const forPage = fakeSession();
            const forBrowser = fakeSession();
            const seen = vi.fn();

            await guardHops(contextWith({ browser: browserWith(forBrowser.session), newCDPSession: async () => forPage.session }), page, check, {
                onRefused: seen,
            });

            return { forBrowser, forPage, seen };
        };

        it("records a worker of the page as refused, never resumes it and never detaches from it", async () => {
            const { forPage, seen } = await setup();

            for (const handler of forPage.handlers) {
                handler(attached("worker"));
            }

            expect(seen).toHaveBeenCalledWith({ resourceType: "worker", url: "https://example.test/w.js" });

            const methods = vi.mocked(forPage.session.send).mock.calls.map(([method]) => method);

            expect(methods).not.toContain("Target.detachFromTarget");
            expect(methods).not.toContain("Runtime.runIfWaitingForDebugger");
        });

        it("records a shared worker of this context as refused and closes it", async () => {
            const { forBrowser, seen } = await setup();

            for (const handler of forBrowser.handlers) {
                handler(attached("shared_worker"));
            }

            expect(seen).toHaveBeenCalledWith({ resourceType: "shared_worker", url: "https://example.test/w.js" });

            await vi.waitFor(() => {
                expect(forBrowser.session.send).toHaveBeenCalledWith("Target.closeTarget", { targetId: "t-shared_worker" });
            });
        });

        it("closes a shared worker whose context the browser does not name, since letting it go would run it", async () => {
            const { forBrowser } = await setup();
            const { sessionId, targetInfo } = attached("shared_worker");

            for (const handler of forBrowser.handlers) {
                handler({ sessionId, targetInfo: { ...targetInfo, browserContextId: undefined } });
            }

            await vi.waitFor(() => {
                expect(forBrowser.session.send).toHaveBeenCalledWith("Target.closeTarget", { targetId: "t-shared_worker" });
            });

            expect(forBrowser.session.send).not.toHaveBeenCalledWith("Target.detachFromTarget", expect.anything());
        });

        it("lets a shared worker of another context of the browser go unchanged", async () => {
            const { forBrowser, seen } = await setup();

            for (const handler of forBrowser.handlers) {
                handler(attached("shared_worker", "other"));
            }

            await vi.waitFor(() => {
                expect(forBrowser.session.send).toHaveBeenCalledWith("Target.detachFromTarget", { sessionId: "s-shared_worker" });
            });

            expect(seen).not.toHaveBeenCalled();
            expect(forBrowser.session.send).not.toHaveBeenCalledWith("Target.closeTarget", expect.anything());
        });
    });

    it("fails closed when the browser has no session of its own for shared workers", async () => {
        const forPage = fakeSession().session;
        const hooks = { onRefused: vi.fn() };

        await expect(guardHops(contextWith({ browser: null, newCDPSession: async () => forPage }), page, check, hooks)).rejects.toBeInstanceOf(
            GuardUnavailableError,
        );
        await expect(
            guardHops(
                contextWith({ browser: { newBrowserCDPSession: rejects } as unknown as Browser, newCDPSession: async () => forPage }),
                page,
                check,
                hooks,
            ),
        ).rejects.toBeInstanceOf(GuardUnavailableError);
    });

    it("reports the state as not tested with the reason browser-unavailable, and loads nothing", async () => {
        const browser = { close: vi.fn(), newContext: async () => contextWith({ newCDPSession: rejects }) } as unknown as Browser;
        const result = await captureState("https://example.test/", "none", {
            budgetMs: 5000,
            resolve: async () => [{ address: "93.184.216.34" }],
            source: { open: async () => browser },
        });

        expect(result.capture).toStrictEqual({ reason: "browser-unavailable", state: "none", status: "not-tested" });
        expect(page.goto).not.toHaveBeenCalled();
    });
});

describe("createRequestGuard with an allow option", () => {
    const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost";

    it("lets the hosts it names through and nothing else that is private", async () => {
        const guard = createRequestGuard({ allow: isLoopback, resolve: PUBLIC });

        await expect(guard("http://127.0.0.1:3000/")).resolves.toBe(true);
        await expect(guard("http://localhost:3000/")).resolves.toBe(true);
        await expect(guard("http://10.0.0.5/")).resolves.toBe(false);
        await expect(guard("http://169.254.169.254/")).resolves.toBe(false);
    });

    it("keeps refusing a scheme that is not http, even for an allowed host", async () => {
        await expect(createRequestGuard({ allow: isLoopback, resolve: PUBLIC })("ftp://127.0.0.1/")).resolves.toBe(false);
    });
});

describe("guardContext", () => {
    type RouteHandler = (route: Route) => Promise<void>;
    type Origin = "embedded" | "main" | "popup" | "unnamed";

    /** A page with one main frame, and requests that come from the main frame, an embedded frame, a popup or a frame the browser cannot name. */
    const setup = async (options: GuardOptions, check: (url: string) => Promise<boolean>, hooks: Partial<GuardHooks> = {}) => {
        // The page and its frames point at each other, so one of them is read before the other is defined.
        /* eslint-disable @typescript-eslint/no-use-before-define */
        const frames = {
            embedded: { page: (): Page => page },
            main: { page: (): Page => page },
            popup: { page: (): Page => popup },
        };
        const page = { mainFrame: () => frames.main } as unknown as Page;
        const popup = {} as unknown as Page;
        /* eslint-enable @typescript-eslint/no-use-before-define */

        let handler: RouteHandler | undefined;
        const context = {
            addInitScript: vi.fn(),
            route: vi.fn(async (_pattern: string, run: RouteHandler) => {
                handler = run;
            }),
            routeWebSocket: vi.fn(),
        } as unknown as BrowserContext;
        const onRefused = vi.fn();

        await guardContext(context, page, check, { onRefused, ...hooks }, options);

        const send = async (url: string, from: Origin, resourceType = "document") => {
            const route = { abort: vi.fn(), continue: vi.fn() };
            const request = {
                frame: () => {
                    if (from === "unnamed") {
                        throw new Error("no frame");
                    }

                    return frames[from];
                },
                resourceType: () => resourceType,
                url: () => url,
            };

            await handler?.({ ...route, request: () => request } as unknown as Route);

            return route;
        };

        return { onRefused, send };
    };

    const everyUrl = async (): Promise<boolean> => true;
    const noUrl = async (): Promise<boolean> => false;

    it("refuses the document of an embedded frame under refuseFrames and says the frame rule was the cause", async () => {
        const { onRefused, send } = await setup({ refuseFrames: true }, everyUrl);
        const route = await send("https://video.test/embed", "embedded");

        expect(route.abort).toHaveBeenCalledWith("blockedbyclient");
        expect(onRefused).toHaveBeenCalledWith(
            expect.objectContaining({ isFrameRefused: true, resourceType: "document", url: "https://video.test/embed" }),
            expect.anything(),
        );
    });

    it("says the frame rule was the cause for a script an embedded frame asks for, too", async () => {
        const { onRefused, send } = await setup({ refuseFrames: true }, everyUrl);

        await send("https://cdn.test/lib.js", "embedded", "script");

        expect(onRefused).toHaveBeenCalledWith(expect.objectContaining({ isFrameRefused: true, resourceType: "script" }), expect.anything());
    });

    it.each<[string, Origin]>([
        ["a popup's document", "popup"],
        ["a request of a frame the browser cannot name", "unnamed"],
        ["a main-frame request the host check refused", "main"],
    ])("does not claim the frame rule for %s", async (_name, from) => {
        const { onRefused, send } = await setup({ refuseFrames: true }, noUrl);

        await send("https://a.test/", from);

        expect(onRefused).toHaveBeenCalledTimes(1);
        expect(onRefused.mock.calls[0]?.[0]).not.toHaveProperty("isFrameRefused", true);
    });

    it("lets an embedded frame through when frames are not refused", async () => {
        const { onRefused, send } = await setup({}, everyUrl);
        const route = await send("https://video.test/embed", "embedded");

        expect(route.continue).toHaveBeenCalledWith();
        expect(onRefused).not.toHaveBeenCalled();
    });

    it("refuses a document the site's robots.txt closes, a redirect hop of the page included, and says the file was the cause", async () => {
        const isDocumentAllowed = async (url: string): Promise<boolean> => !url.includes("/de/");
        const { onRefused, send } = await setup({ isDocumentAllowed }, everyUrl);
        const open = await send("https://a.test/kontakt", "main");
        const closed = await send("https://a.test/de/kontakt", "main");

        expect(open.continue).toHaveBeenCalledWith();
        expect(closed.abort).toHaveBeenCalledWith("blockedbyclient");
        expect(onRefused).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ isClosedBySite: true, resourceType: "document", url: "https://a.test/de/kontakt" }),
            expect.anything(),
        );
    });

    it("asks the file about documents only: a script of the page is what a visitor's browser loads with it", async () => {
        const isDocumentAllowed = vi.fn(async () => false);
        const { send } = await setup({ isDocumentAllowed }, everyUrl);
        const route = await send("https://a.test/lib.js", "main", "script");

        expect(route.continue).toHaveBeenCalledWith();
        expect(isDocumentAllowed).not.toHaveBeenCalled();
    });

    it("runs without an onSeen hook", async () => {
        const { send } = await setup({ refuseFrames: true }, everyUrl);

        await expect(send("https://video.test/embed", "embedded")).resolves.toBeDefined();
    });
});

describe("the page loads of a guarded page, as the check's ledger holds them", () => {
    type Paused = (event: unknown) => void;

    /** A page whose requests the test pauses one by one: what the guard did with each (`Fetch.continueRequest` or `Fetch.failRequest`). */
    const pausedPage = async (
        check: (url: string) => Promise<boolean> = async () => true,
        options: GuardOptions = {},
        onRefused: GuardHooks["onRefused"] = vi.fn(),
    ): Promise<{ answers: () => string[]; ask: (url: string, resourceType?: string) => Promise<void> }> => {
        let paused: Paused | undefined;
        const sent: string[] = [];
        const session = {
            on: vi.fn((event: string, handler: Paused) => {
                if (event === "Fetch.requestPaused") {
                    paused = handler;
                }
            }),
            send: vi.fn(async (method: string, parameters?: { errorReason?: string }) => {
                sent.push(method === "Fetch.failRequest" ? `fail ${parameters?.errorReason ?? ""}` : method === "Fetch.continueRequest" ? "continue" : "");

                return method === "Target.getTargetInfo" ? { targetInfo: { browserContextId: "ctx" } } : {};
            }),
        } as unknown as CDPSession;
        const context = {
            addInitScript: vi.fn(),
            browser: () => ({ newBrowserCDPSession: async () => session }),
            newCDPSession: async () => session,
        } as unknown as BrowserContext;

        await guardHops(context, {} as Page, check, { onRefused }, options);

        let id = 0;

        return {
            answers: () => sent.filter((entry) => entry !== ""),
            ask: async (url, resourceType = "Document") => {
                id += 1;
                paused?.({ request: { url }, requestId: String(id), resourceType });
                await vi.waitFor(() => {
                    expect(sent.filter((entry) => entry !== "").length).toBe(id);
                });
            },
        };
    };

    it("loads an address as a page as often as a visit needs, and the next time not: the ledger then says the browsers must leave the site", async () => {
        await withHostLedger(async () => {
            const page = await pausedPage();

            for (let index = 0; index < MAX_PAGE_LOADS_PER_ADDRESS; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- one request after the other, as a page asks
                await page.ask("https://example.test/#a");
            }

            expect(page.answers()).toStrictEqual(Array.from({ length: MAX_PAGE_LOADS_PER_ADDRESS }, () => "continue"));
            expect(hostLedger()?.browserStopped("https://example.test/")).toBeUndefined();

            await page.ask("https://example.test/");

            expect(page.answers().at(-1)).toBe("fail Aborted");
            expect(hostLedger()?.browserStopped("https://example.test/")).toBe("redirects");
            // The page loader reads the answer of such a page as a page: only the browsers leave it.
            expect(hostLedger()?.stopped("https://example.test/")).toBeUndefined();
        });
    });

    it("holds each document the page loads, a hop of a redirect included, to the file of its host before it is requested, and tells the guard it was the file", async () => {
        const onRefused = vi.fn();
        const page = await pausedPage(async () => true, { isDocumentAllowed: async (url) => !url.includes("/de/") }, onRefused);

        await page.ask("https://example.test/kontakt");
        await page.ask("https://example.test/de/kontakt");
        // What the page loads with the document is not a page of the check.
        await page.ask("https://example.test/de/app.js", "Script");

        expect(page.answers()).toStrictEqual(["continue", "fail BlockedByClient", "continue"]);
        expect(onRefused).toHaveBeenCalledExactlyOnceWith({
            isClosedBySite: true,
            isSubframe: false,
            resourceType: "document",
            url: "https://example.test/de/kontakt",
        });
    });

    it("lets every document through without a test of the file, as ever", async () => {
        const page = await pausedPage();

        await page.ask("https://example.test/de/kontakt");

        expect(page.answers()).toStrictEqual(["continue"]);
    });

    it("refuses a hop of a redirect to a public-looking name that resolves to a private address, and lets a public one through", async () => {
        const names: Record<string, string> = {
            "inside.example.test": "10.0.0.1",
            "mapped.example.test": "::ffff:a00:1",
            "outside.example.test": "93.184.216.34",
        };
        const page = await pausedPage(createRequestGuard({ resolve: async (host) => [{ address: names[host] ?? "10.0.0.1" }] }));

        await page.ask("https://outside.example.test/");
        await page.ask("https://inside.example.test/admin");
        await page.ask("https://mapped.example.test/");

        expect(page.answers()).toStrictEqual(["continue", "fail BlockedByClient", "fail BlockedByClient"]);
    });

    it("counts each address on its own, and the images and scripts of a page that is not stopped not at all", async () => {
        await withHostLedger(async () => {
            const page = await pausedPage();

            for (let index = 0; index < MAX_PAGE_LOADS_PER_ADDRESS + 3; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- one request after the other, as a page asks
                await page.ask("https://example.test/script.js", "Script");
            }

            await page.ask("https://example.test/a");
            await page.ask("https://example.test/b");

            expect(page.answers().every((entry) => entry === "continue")).toBe(true);
        });
    });

    it("sends nothing more to a site that asked to be left alone: not a page, not a script, not an image", async () => {
        await withHostLedger(async () => {
            const page = await pausedPage();

            hostLedger()?.stop("https://example.test/", "rate-limited");
            await page.ask("https://www.example.test/", "Document");
            await page.ask("https://example.test/app.js", "Script");
            await page.ask("https://example.test/logo.png", "Image");
            await page.ask("https://other.test/", "Document");

            expect(page.answers()).toStrictEqual(["fail Aborted", "fail Aborted", "fail Aborted", "continue"]);
        });
    });

    it("cuts a page that loads itself again and again outside a check's ledger too, though nobody is told", async () => {
        const page = await pausedPage();

        for (let index = 0; index < MAX_PAGE_LOADS_PER_ADDRESS + 1; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- one request after the other, as a page asks
            await page.ask("https://example.test/");
        }

        expect(
            page
                .answers()
                .slice(0, MAX_PAGE_LOADS_PER_ADDRESS)
                .every((entry) => entry === "continue"),
        ).toBe(true);
        expect(page.answers().at(-1)).toBe("fail Aborted");
    });
});
