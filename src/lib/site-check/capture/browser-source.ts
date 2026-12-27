import type { Browser } from "playwright-core";

import { findLocalBrowser } from "@/lib/local-browser";
import { acquirePinnedProxy, isPinningAsked, markPinnedBrowser, pinnedBrowserArgs } from "@/lib/site-check/capture/pinning";

/**
 * Where the capture gets its browser. With `BROWSER_WS_ENDPOINT` set it connects to that browser over the browser
 * protocol. Without it, in development only, it starts the browser installed on this machine. Otherwise it fails with
 * `BrowserUnavailableError`, which the capture reports as a state that was not tested.
 *
 * With `ENGINE_PINNED_PROXY=1` the browser is only ever launched here, with the flags that send every connection through the engine's pinning proxy (`pinning.ts`). A remote
 * browser (`BROWSER_WS_ENDPOINT`) cannot be pinned and is not used then, and neither is a launch while the proxy is not running: both are `BrowserUnavailableError`.
 *
 * The endpoint holds a provider token. It is never logged, put into an error or kept as the `cause` of one: the error
 * a failed connection throws is dropped, since its text may repeat the endpoint.
 */

const CONNECT_TIMEOUT_MS = 6000;
/** Starting a local browser takes longer than connecting to one: a cold start on a busy CI runner was seen to take over 6 seconds, with another browser starting beside it. The state's own deadline still bounds it. */
const LAUNCH_TIMEOUT_MS = 20_000;

class BrowserUnavailableError extends Error {
    public constructor() {
        super("browser-unavailable");
        this.name = "BrowserUnavailableError";
    }
}

interface BrowserSource {
    /** A browser of its own for one capture session. The caller closes it. Throws `BrowserUnavailableError` when there is none. */
    open: () => Promise<Browser>;
}

interface BrowserSourceOptions {
    connect?: ((endpoint: string, timeoutMs: number) => Promise<Browser>) | undefined;
    /** Defaults to `process.env`. */
    env?: Readonly<Record<string, string | undefined>> | undefined;
    findBrowser?: (() => string | undefined) | undefined;
    /** Defaults to the build's own flag, and to false where the code runs without one (a command line check). */
    isProd?: boolean | undefined;
    /** Gets the browser's launch flags (the proxy's) as a third argument only when pinning is on. */
    launch?: ((executablePath: string, timeoutMs: number, args?: readonly string[]) => Promise<Browser>) | undefined;
    timeoutMs?: number | undefined;
}

const isProductionBuild = (): boolean => {
    try {
        return import.meta.env.PROD;
    } catch {
        // Run without the build tool's variables, for instance by a command line check: that is not a deployed site.
        return false;
    }
};

const connectOverCdp = async (endpoint: string, timeoutMs: number): Promise<Browser> => {
    const { chromium } = await import("playwright-core");

    return chromium.connectOverCDP(endpoint, { timeout: timeoutMs });
};

/** `args` are the browser's own launch flags: only the pinning proxy's (`pinnedBrowserArgs`) are ever passed. */
const launchLocal = async (executablePath: string, timeoutMs: number, args: readonly string[] = []): Promise<Browser> => {
    const { chromium } = await import("playwright-core");

    return chromium.launch({ args: [...args], executablePath, headless: true, timeout: timeoutMs });
};

const createBrowserSource = (options: BrowserSourceOptions = {}): BrowserSource => {
    const { connect = connectOverCdp, env = process.env, findBrowser = findLocalBrowser, launch = launchLocal, timeoutMs = CONNECT_TIMEOUT_MS } = options;

    return {
        open: async () => {
            const endpoint = env.BROWSER_WS_ENDPOINT?.trim();
            // With pinning asked for, a browser that is not launched here, behind the proxy, is not a browser: a remote one cannot take the flags.
            const isPinned = isPinningAsked(env);

            if (endpoint !== undefined && endpoint !== "") {
                if (isPinned) {
                    throw new BrowserUnavailableError();
                }

                try {
                    return await connect(endpoint, timeoutMs);
                } catch {
                    // Dropped on purpose: its text may hold the endpoint, and with it the provider token.
                    throw new BrowserUnavailableError();
                }
            }

            if (options.isProd ?? isProductionBuild()) {
                throw new BrowserUnavailableError();
            }

            // Only in development: the browser installed on this machine.
            const executablePath = findBrowser();

            if (executablePath === undefined) {
                throw new BrowserUnavailableError();
            }

            const launchTimeoutMs = options.timeoutMs ?? LAUNCH_TIMEOUT_MS;

            if (!isPinned) {
                try {
                    return await launch(executablePath, launchTimeoutMs);
                } catch {
                    throw new BrowserUnavailableError();
                }
            }

            // Fail closed: the proxy was asked for, so a browser is only started behind one of its own. None to be had (the pool is not running or is full) is no browser.
            const lease = await acquirePinnedProxy();

            if (lease === undefined) {
                throw new BrowserUnavailableError();
            }

            try {
                const browser = await launch(executablePath, launchTimeoutMs, pinnedBrowserArgs(lease.port));

                markPinnedBrowser(browser, lease.port);
                browser.once("disconnected", () => {
                    void lease.release();
                });

                return browser;
            } catch {
                await lease.release();

                throw new BrowserUnavailableError();
            }
        },
    };
};

export type { BrowserSource, BrowserSourceOptions };
export { BrowserUnavailableError, createBrowserSource };
