import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Script } from "node:vm";

import { findLocalBrowser } from "@/lib/local-browser";
import { isPinningAsked } from "@/lib/site-check/capture/pinning";
import { autoconsentAssetPaths } from "@/lib/site-check/consent/banner";

/**
 * What the engine checks about its own install before it listens. Without them it answers, and answers wrongly: with no
 * `playwright-core` every browser part reports "no browser", and with no consent data files a page that has a banner is read
 * as a page without one (`captured`, banner not recognised). A container that lacks them should fail at deploy, not on a customer's check.
 *
 * The checks are synchronous and cheap, and never open the browser or the network: a hosted browser's address is checked for its form only.
 * `ENGINE_BROWSER=0` skips the browser's checks; `ENGINE_SELF_CHECK=0` skips them all.
 */

type SelfCheckEnvironment = Readonly<Record<string, string | undefined>>;

/** What the checks look at, so a test can describe an install without touching the real one. */
interface SelfCheckProbes {
    /** The two files of the consent data. Throws when the package is not installed. */
    assets: () => { rules: string; script: string };
    exists: (path: string) => boolean;
    findBrowser: (env: SelfCheckEnvironment) => string | undefined;
    read: (path: string) => string;
    /** Throws when the package cannot be found. */
    resolvePackage: (name: string) => string;
}

const REAL_PROBES: SelfCheckProbes = {
    assets: autoconsentAssetPaths,
    exists: existsSync,
    findBrowser: (env) => findLocalBrowser({ env }),
    read: (path) => readFileSync(path, "utf8"),
    resolvePackage: (name) => createRequire(import.meta.url).resolve(name),
};

/** The schemes a browser address may have: `connectOverCDP` takes all four. */
const ENDPOINT_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);

const canRun = (work: () => void): boolean => {
    try {
        work();

        return true;
    } catch {
        return false;
    }
};

/** The file's text, or an empty one when it cannot be read: an empty text is neither JSON nor a script. */
const textOf = (probes: SelfCheckProbes, path: string): string => {
    try {
        return probes.read(path);
    } catch {
        return "";
    }
};

const dataFailures = (probes: SelfCheckProbes): string[] => {
    let paths: { rules: string; script: string };

    try {
        paths = probes.assets();
    } catch {
        return ["the consent data is missing: @duckduckgo/autoconsent is not installed"];
    }

    const failures: string[] = [];
    const script = textOf(probes, paths.script);

    if (!canRun(() => JSON.parse(textOf(probes, paths.rules)))) {
        failures.push("the consent rules (autoconsent rules/rules.json) are missing or are not valid JSON");
    }

    // Compiled, never run. An empty file compiles, and is not the script.
    if (script.trim() === "" || !canRun(() => new Script(script))) {
        failures.push("the consent script (autoconsent.playwright.js) is missing or does not parse");
    }

    return failures;
};

const browserFailures = (env: SelfCheckEnvironment, probes: SelfCheckProbes): string[] => {
    const endpoint = env.BROWSER_WS_ENDPOINT?.trim() ?? "";

    if (endpoint !== "") {
        // A remote browser takes no launch flags, so it cannot be put behind the pinning proxy, and with the proxy asked for no check would get a browser at all.
        if (isPinningAsked(env)) {
            return ["ENGINE_PINNED_PROXY=1 cannot be used with BROWSER_WS_ENDPOINT: a remote browser cannot be pinned"];
        }

        // The address holds a provider token: it is never repeated, and the browser is not asked for.
        return URL.canParse(endpoint) && ENDPOINT_PROTOCOLS.has(new URL(endpoint).protocol)
            ? []
            : ["BROWSER_WS_ENDPOINT is not a ws, wss, http or https address"];
    }

    const browser = probes.findBrowser(env);

    if (browser !== undefined && probes.exists(browser)) {
        return [];
    }

    return [
        env.CHROMIUM_PATH === undefined || env.CHROMIUM_PATH === ""
            ? "no browser: install Chrome or Chromium, or set BROWSER_WS_ENDPOINT or CHROMIUM_PATH"
            : "CHROMIUM_PATH does not point at an existing file",
    ];
};

/** One line for each failed check; none when the install is fit to answer. */
const selfCheckFailures = (env: SelfCheckEnvironment, probes: SelfCheckProbes = REAL_PROBES): string[] => {
    if (env.ENGINE_SELF_CHECK === "0") {
        return [];
    }

    const failures: string[] = [];

    if (!canRun(() => probes.resolvePackage("playwright-core"))) {
        failures.push("playwright-core is not installed");
    }

    if (env.ENGINE_BROWSER !== "0") {
        failures.push(...dataFailures(probes), ...browserFailures(env, probes));
    }

    return failures.map((failure) => `engine self-check failed: ${failure} (ENGINE_SELF_CHECK=0 skips this check)`);
};

export type { SelfCheckEnvironment, SelfCheckProbes };
export { selfCheckFailures };
