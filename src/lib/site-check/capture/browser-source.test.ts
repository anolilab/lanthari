import type { Browser } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BrowserUnavailableError, createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { pinnedPortOf, setPinnedProxyProvider } from "@/lib/site-check/capture/pinning";

// eslint-disable-next-line no-secrets/no-secrets -- an invented token for the test
const TOKEN = "tok_5f3a91c2d7e84b06";
const ENDPOINT = `wss://browser.example.test/session?token=${TOKEN}`;

// A stand-in: the source only hands the browser on and never calls it.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
const fakeBrowser = { name: "browser" } as unknown as Browser;

describe("createBrowserSource", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("connects to the endpoint when one is set, and starts nothing", async () => {
        const connect = vi.fn(async () => fakeBrowser);
        const launch = vi.fn(async () => fakeBrowser);
        const source = createBrowserSource({ connect, env: { BROWSER_WS_ENDPOINT: ENDPOINT }, findBrowser: () => "/bin/chrome", isProd: true, launch });

        await expect(source.open()).resolves.toBe(fakeBrowser);
        expect(connect).toHaveBeenCalledWith(ENDPOINT, expect.any(Number));
        expect(launch).not.toHaveBeenCalled();
    });

    it("starts the local browser in development when no endpoint is set", async () => {
        const launch = vi.fn(async () => fakeBrowser);
        const source = createBrowserSource({ connect: vi.fn(), env: {}, findBrowser: () => "/bin/chrome", isProd: false, launch });

        await expect(source.open()).resolves.toBe(fakeBrowser);
        expect(launch).toHaveBeenCalledWith("/bin/chrome", 20_000);
    });

    it("gives a local launch more time than a connection, and keeps a time that was passed in", async () => {
        const launch = vi.fn(async () => fakeBrowser);

        await createBrowserSource({ connect: vi.fn(), env: {}, findBrowser: () => "/bin/chrome", isProd: false, launch, timeoutMs: 1234 }).open();

        expect(launch).toHaveBeenCalledWith("/bin/chrome", 1234);
    });

    it("treats an empty endpoint as none", async () => {
        const launch = vi.fn(async () => fakeBrowser);
        const connect = vi.fn(async () => fakeBrowser);

        await createBrowserSource({ connect, env: { BROWSER_WS_ENDPOINT: "  " }, findBrowser: () => "/bin/chrome", isProd: false, launch }).open();

        expect(connect).not.toHaveBeenCalled();
        expect(launch).toHaveBeenCalledTimes(1);
    });

    it("fails in production when no endpoint is set, and never looks for a local browser", async () => {
        const findBrowser = vi.fn(() => "/bin/chrome");
        const launch = vi.fn(async () => fakeBrowser);
        const source = createBrowserSource({ connect: vi.fn(), env: {}, findBrowser, isProd: true, launch });

        await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
        expect(findBrowser).not.toHaveBeenCalled();
        expect(launch).not.toHaveBeenCalled();
    });

    it("fails in development when there is no local browser", async () => {
        const source = createBrowserSource({ connect: vi.fn(), env: {}, findBrowser: () => undefined, isProd: false, launch: vi.fn() });

        await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
    });

    it("fails when the local browser does not start", async () => {
        const source = createBrowserSource({
            env: {},
            findBrowser: () => "/bin/chrome",
            isProd: false,
            launch: async () => {
                throw new Error("spawn failed");
            },
        });

        await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
    });

    it("never falls back to a local browser when the endpoint does not answer", async () => {
        const launch = vi.fn(async () => fakeBrowser);
        const source = createBrowserSource({
            connect: async () => {
                throw new Error("no answer");
            },
            env: { BROWSER_WS_ENDPOINT: ENDPOINT },
            findBrowser: () => "/bin/chrome",
            isProd: false,
            launch,
        });

        await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
        expect(launch).not.toHaveBeenCalled();
    });

    it("keeps the provider token out of the error, its cause and the console when the connection fails", async () => {
        const spies = (["error", "info", "log", "warn"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
        const source = createBrowserSource({
            connect: async (endpoint) => {
                throw new Error(`connect ECONNREFUSED ${endpoint}`);
            },
            env: { BROWSER_WS_ENDPOINT: ENDPOINT },
            isProd: true,
        });

        await expect(source.open()).rejects.toSatisfy(
            (error: unknown) =>
                error instanceof BrowserUnavailableError &&
                error.message === "browser-unavailable" &&
                error.cause === undefined &&
                !`${error.message}${error.stack ?? ""}${JSON.stringify(error)}`.includes(TOKEN),
        );

        for (const spy of spies) {
            expect(spy).not.toHaveBeenCalled();
        }
    });

    describe("with ENGINE_PINNED_PROXY=1", () => {
        /** A browser that says when it is gone, as a real one does. */
        const browserWithEvents = (): { browser: Browser; disconnect: () => void } => {
            let onDisconnect: (() => void) | undefined;
            const browser = {
                once: (_event: string, listener: () => void) => {
                    onDisconnect = listener;
                },
            };

            // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a stand-in with the one method the source uses
            return { browser: browser as unknown as Browser, disconnect: () => onDisconnect?.() };
        };

        afterEach(() => {
            setPinnedProxyProvider(undefined);
        });

        it("launches the local browser behind a proxy of its own, with the flags that send everything through it, and gives the proxy back when the browser is gone", async () => {
            const release = vi.fn(async () => undefined);
            const { browser, disconnect } = browserWithEvents();

            setPinnedProxyProvider(async () => ({ port: 5480, release }));

            const launch = vi.fn(async () => browser);

            await expect(
                createBrowserSource({ connect: vi.fn(), env: { ENGINE_PINNED_PROXY: "1" }, findBrowser: () => "/bin/chrome", isProd: false, launch }).open(),
            ).resolves.toBe(browser);

            expect(launch).toHaveBeenCalledWith("/bin/chrome", 20_000, [
                "--proxy-server=socks5://127.0.0.1:5480",
                "--proxy-bypass-list=<-loopback>",
                "--disable-quic",
                "--webrtc-ip-handling-policy=disable_non_proxied_udp",
            ]);
            expect(pinnedPortOf(browser)).toBe(5480);
            expect(release).not.toHaveBeenCalled();

            disconnect();

            expect(release).toHaveBeenCalledTimes(1);
        });

        it("gives the proxy back when the browser does not start", async () => {
            const release = vi.fn(async () => undefined);

            setPinnedProxyProvider(async () => ({ port: 5480, release }));

            const source = createBrowserSource({
                connect: vi.fn(),
                env: { ENGINE_PINNED_PROXY: "1" },
                findBrowser: () => "/bin/chrome",
                isProd: false,
                launch: async () => {
                    throw new Error("spawn failed");
                },
            });

            await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
            expect(release).toHaveBeenCalledTimes(1);
        });

        it("fails closed when no proxy is running: no browser is launched without one", async () => {
            const launch = vi.fn(async () => fakeBrowser);
            const source = createBrowserSource({
                connect: vi.fn(),
                env: { ENGINE_PINNED_PROXY: "1" },
                findBrowser: () => "/bin/chrome",
                isProd: false,
                launch,
            });

            await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
            expect(launch).not.toHaveBeenCalled();
        });

        it("fails closed when the pool has no proxy for another browser", async () => {
            setPinnedProxyProvider(async () => {
                throw new Error("no pinning proxy for another browser");
            });

            const launch = vi.fn(async () => fakeBrowser);
            const source = createBrowserSource({
                connect: vi.fn(),
                env: { ENGINE_PINNED_PROXY: "1" },
                findBrowser: () => "/bin/chrome",
                isProd: false,
                launch,
            });

            await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
            expect(launch).not.toHaveBeenCalled();
        });

        it("does not take a port from the environment: only the pool that the server started hands one out", async () => {
            const launch = vi.fn(async () => fakeBrowser);
            const source = createBrowserSource({
                connect: vi.fn(),
                env: { ENGINE_PINNED_PROXY: "1", ENGINE_PINNED_PROXY_PORT: "5480" },
                findBrowser: () => "/bin/chrome",
                isProd: false,
                launch,
            });

            await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
            expect(launch).not.toHaveBeenCalled();
        });

        it("does not connect to a remote browser, which cannot take the flags, even with a pool running", async () => {
            setPinnedProxyProvider(async () => ({ port: 5480, release: async () => undefined }));

            const connect = vi.fn(async () => fakeBrowser);
            const launch = vi.fn(async () => fakeBrowser);
            const source = createBrowserSource({
                connect,
                env: { BROWSER_WS_ENDPOINT: ENDPOINT, ENGINE_PINNED_PROXY: "1" },
                findBrowser: () => "/bin/chrome",
                isProd: false,
                launch,
            });

            await expect(source.open()).rejects.toBeInstanceOf(BrowserUnavailableError);
            expect(connect).not.toHaveBeenCalled();
            expect(launch).not.toHaveBeenCalled();
        });

        it("leaves a launch as it was when the flag is not 1, whatever pool is running", async () => {
            setPinnedProxyProvider(async () => ({ port: 5480, release: async () => undefined }));

            const launch = vi.fn(async () => fakeBrowser);

            await createBrowserSource({ connect: vi.fn(), env: { ENGINE_PINNED_PROXY: "0" }, findBrowser: () => "/bin/chrome", isProd: false, launch }).open();

            expect(launch).toHaveBeenCalledWith("/bin/chrome", 20_000);
        });
    });
});
