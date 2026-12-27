import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Finds a Chromium-based browser on the developer's machine, for tests and for the checks that need a browser while
 * they run locally. A deployed site never uses it: there the browser comes from `BROWSER_WS_ENDPOINT`.
 */

interface Probe {
    env?: Record<string, string | undefined>;
    exists?: (path: string) => boolean;
    home?: string;
    list?: (directory: string) => string[];
    platform?: NodeJS.Platform;
}

const systemBrowsers = (platform: NodeJS.Platform, env: Record<string, string | undefined>): string[] => {
    switch (platform) {
        case "darwin": {
            return [
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            ];
        }
        case "linux": {
            return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
        }
        case "win32": {
            const roots = [
                env.ProgramFiles ?? String.raw`C:\Program Files`,
                env["ProgramFiles(x86)"] ?? String.raw`C:\Program Files (x86)`,
                env.LOCALAPPDATA ?? "",
            ];

            return roots.filter((root) => root !== "").map((root) => join(root, "Google", "Chrome", "Application", "chrome.exe"));
        }
        default: {
            return [];
        }
    }
};

/** Where Playwright keeps the browsers it downloads, and the name of its headless shell in each platform's folder. */
const playwrightCache = (platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>): string => {
    switch (platform) {
        case "darwin": {
            return join(home, "Library", "Caches", "ms-playwright");
        }
        case "win32": {
            return join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "ms-playwright");
        }
        default: {
            return join(home, ".cache", "ms-playwright");
        }
    }
};

const SHELL_NAME = /^chrome-headless-shell/;

/** The headless shells Playwright downloaded, newest first. */
const playwrightShells = ({
    env = {},
    exists = existsSync,
    home = homedir(),
    list = (directory) => readdirSync(directory),
    platform = process.platform,
}: Probe): string[] => {
    const cache = playwrightCache(platform, home, env);

    if (!exists(cache)) {
        return [];
    }

    const executable = platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell";

    const shells = list(cache).filter((name) => name.startsWith("chromium_headless_shell-"));
    // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target (ES2022) has no toSorted; the array is a copy
    const newestFirst = [...shells].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

    return newestFirst
        .flatMap((name) =>
            list(join(cache, name))
                .filter((folder) => SHELL_NAME.test(folder))
                .map((folder) => join(cache, name, folder, executable)),
        )
        .filter((path) => exists(path));
};

/**
 * The browser to use: `CHROMIUM_PATH` when it is set, else an installed Chrome, Chromium or Edge, else a headless shell
 * that Playwright downloaded. Undefined when there is none.
 */
const findLocalBrowser = (probe: Probe = {}): string | undefined => {
    const { env = process.env, exists = existsSync, platform = process.platform } = probe;

    if (env.CHROMIUM_PATH) {
        return env.CHROMIUM_PATH;
    }

    return [...systemBrowsers(platform, env), ...playwrightShells({ ...probe, env, exists, platform })].find((path) => exists(path));
};

export type { Probe };
export { findLocalBrowser };
