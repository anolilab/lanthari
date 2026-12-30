import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { startEngine } from "@/server/engine-server";
import type { SelfCheckProbes } from "@/server/self-check";
import { selfCheckFailures } from "@/server/self-check";

/** An install that passes every check; a test breaks one part of it. */
const healthy = (): SelfCheckProbes => {
    return {
        assets: () => {
            return { rules: "/fake/rules.json", script: "/fake/script.js" };
        },
        exists: () => true,
        findBrowser: () => "/fake/chrome",
        read: (path) => (path.endsWith(".json") ? '{"rules":[]}' : "const answer = 42;"),
        resolvePackage: (name) => `/fake/${name}`,
    };
};

const LOCAL: Record<string, string> = {};
const HOSTED = { BROWSER_WS_ENDPOINT: "wss://browser.example.test/?token=secret-token" };

describe("selfCheckFailures", () => {
    it("refuses a hosted browser while the pinning proxy is asked for: a remote browser cannot be pinned", () => {
        expect(selfCheckFailures({ ...HOSTED, ENGINE_PINNED_PROXY: "1" }, healthy())).toStrictEqual([
            "engine self-check failed: ENGINE_PINNED_PROXY=1 cannot be used with BROWSER_WS_ENDPOINT: a remote browser cannot be pinned (ENGINE_SELF_CHECK=0 skips this check)",
        ]);
        expect(selfCheckFailures({ ...HOSTED, ENGINE_PINNED_PROXY: "0" }, healthy())).toStrictEqual([]);
    });

    it("passes on the install of this repository", () => {
        // A hosted browser address, so the result does not depend on a Chrome being installed on the machine that runs the test.
        expect(selfCheckFailures(HOSTED)).toStrictEqual([]);
    });

    it("passes on a healthy install, with a local browser or a hosted one", () => {
        expect(selfCheckFailures(LOCAL, healthy())).toStrictEqual([]);
        expect(selfCheckFailures(HOSTED, healthy())).toStrictEqual([]);
    });

    it("says when playwright-core cannot be found", () => {
        const probes = {
            ...healthy(),
            resolvePackage: () => {
                throw new Error("not found");
            },
        };

        expect(selfCheckFailures(LOCAL, probes)).toStrictEqual([
            "engine self-check failed: playwright-core is not installed (ENGINE_SELF_CHECK=0 skips this check)",
        ]);
    });

    it("says when the autoconsent package is not installed", () => {
        const probes = {
            ...healthy(),
            assets: () => {
                throw new Error("not found");
            },
        };

        expect(selfCheckFailures(LOCAL, probes)).toStrictEqual([
            "engine self-check failed: the consent data is missing: @duckduckgo/autoconsent is not installed (ENGINE_SELF_CHECK=0 skips this check)",
        ]);
    });

    it("says when the rules file is missing or is not JSON, and leaves the script out of that line", () => {
        const unreadable = {
            ...healthy(),
            read: (path: string) => {
                if (path.endsWith(".json")) {
                    throw new Error("ENOENT");
                }

                return healthy().read(path);
            },
        };
        const notJson = { ...healthy(), read: (path: string) => (path.endsWith(".json") ? "<html>" : healthy().read(path)) };

        for (const probes of [unreadable, notJson]) {
            expect(selfCheckFailures(LOCAL, probes)).toStrictEqual([
                "engine self-check failed: the consent rules (autoconsent rules/rules.json) are missing or are not valid JSON (ENGINE_SELF_CHECK=0 skips this check)",
            ]);
        }
    });

    it("says when the content script is missing or does not parse", () => {
        const notScript = { ...healthy(), read: (path: string) => (path.endsWith(".json") ? "{}" : "const = ;") };
        const unreadable = {
            ...healthy(),
            read: (path: string) => {
                if (path.endsWith(".js")) {
                    throw new Error("ENOENT");
                }

                return "{}";
            },
        };

        for (const probes of [notScript, unreadable]) {
            expect(selfCheckFailures(LOCAL, probes)).toStrictEqual([
                "engine self-check failed: the consent script (autoconsent.playwright.js) is missing or does not parse (ENGINE_SELF_CHECK=0 skips this check)",
            ]);
        }
    });

    it("reports every failed check, one line each", () => {
        const probes = {
            ...healthy(),
            exists: () => false,
            read: () => "",
            resolvePackage: () => {
                throw new Error("not found");
            },
        };

        expect(selfCheckFailures(LOCAL, probes)).toHaveLength(4);
    });

    it("says when there is no browser, and when CHROMIUM_PATH points at nothing", () => {
        const none = { ...healthy(), findBrowser: () => undefined };
        const stale = { ...healthy(), exists: (path: string) => path !== "/stale/chrome", findBrowser: () => "/stale/chrome" };

        expect(selfCheckFailures(LOCAL, none)).toStrictEqual([
            "engine self-check failed: no browser: install Chrome or Chromium, or set BROWSER_WS_ENDPOINT or CHROMIUM_PATH (ENGINE_SELF_CHECK=0 skips this check)",
        ]);
        expect(selfCheckFailures({ CHROMIUM_PATH: "/stale/chrome" }, stale)).toStrictEqual([
            "engine self-check failed: CHROMIUM_PATH does not point at an existing file (ENGINE_SELF_CHECK=0 skips this check)",
        ]);
    });

    it.each([
        "wss://browser.example.test/?token=abc",
        "ws://127.0.0.1:9222/devtools/browser/x",
        "https://browser.example.test/cdp?token=abc",
        "http://127.0.0.1:9222",
    ])("accepts the hosted browser address %s without connecting", (endpoint) => {
        const probes = { ...healthy(), findBrowser: vi.fn(() => undefined) };

        expect(selfCheckFailures({ BROWSER_WS_ENDPOINT: endpoint }, probes)).toStrictEqual([]);
        expect(probes.findBrowser).not.toHaveBeenCalled();
    });

    it.each(["not an address", "ftp://browser.example.test/?token=secret-token", "browser.example.test:9222/?token=secret-token"])(
        "refuses the hosted browser address %j and never repeats it",
        (endpoint) => {
            const failures = selfCheckFailures({ BROWSER_WS_ENDPOINT: endpoint }, healthy());

            expect(failures).toStrictEqual([
                "engine self-check failed: BROWSER_WS_ENDPOINT is not a ws, wss, http or https address (ENGINE_SELF_CHECK=0 skips this check)",
            ]);
            expect(failures.join("")).not.toContain("secret-token");
        },
    );

    it("skips the data files and the browser when ENGINE_BROWSER is 0, but still looks for playwright-core", () => {
        const broken = {
            ...healthy(),
            assets: () => {
                throw new Error("not found");
            },
            findBrowser: () => undefined,
        };

        expect(selfCheckFailures({ ENGINE_BROWSER: "0" }, broken)).toStrictEqual([]);
        const withoutPlaywright = {
            ...broken,
            resolvePackage: () => {
                throw new Error("not found");
            },
        };

        expect(selfCheckFailures({ ENGINE_BROWSER: "0" }, withoutPlaywright)).toStrictEqual([
            "engine self-check failed: playwright-core is not installed (ENGINE_SELF_CHECK=0 skips this check)",
        ]);
    });

    it("runs every check for any other value of ENGINE_BROWSER", () => {
        const none = { ...healthy(), findBrowser: () => undefined };

        expect(selfCheckFailures({ ENGINE_BROWSER: "1" }, none)).toHaveLength(1);
    });

    it("skips everything when ENGINE_SELF_CHECK is 0", () => {
        const probes = {
            assets: () => {
                throw new Error("not found");
            },
            exists: () => false,
            findBrowser: () => undefined,
            read: () => "",
            resolvePackage: () => {
                throw new Error("not found");
            },
        };

        expect(selfCheckFailures({ ENGINE_SELF_CHECK: "0" }, probes)).toStrictEqual([]);
        expect(selfCheckFailures({ ENGINE_SELF_CHECK: "1" }, probes).length).toBeGreaterThan(0);
    });
});

describe("startEngine with a self-check", () => {
    it("starts nothing and says why when the check fails, before it listens", () => {
        const started = startEngine({ ENGINE_PORT: "0" }, undefined, () => ["first failure", "second failure"]);

        expect(started).toStrictEqual({ refusal: "first failure\nsecond failure" });
    });

    it("listens when the check passes", async () => {
        const started = startEngine({ ENGINE_PORT: "0" }, undefined, () => []);

        expect(started).toHaveProperty("server");

        if ("server" in started) {
            await new Promise((resolve) => started.server.close(resolve));
        }
    });
});

describe("pnpm engine:start", () => {
    // The child's own limit decides how long it may take; the test waits longer, so only a hung child fails it, not vitest's default of five seconds.
    const CHILD_LIMIT_MS = 60_000;
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const start = (env: Record<string, string>) =>
        spawnSync(process.execPath, ["--import", "./src/cli/register.mjs", "src/server/engine-server.ts"], {
            cwd: root,
            encoding: "utf8",
            env: { ENGINE_PORT: "0", PATH: process.env.PATH ?? "", ...env },
            timeout: CHILD_LIMIT_MS,
        });

    it(
        "exits non-zero before it listens when the install is broken, one line on stderr",
        () => {
            const result = start({ CHROMIUM_PATH: "/nonexistent/chrome-for-the-test" });

            expect(result.status).toBe(1);
            // Node's own deprecation notice for the loader hook may follow the line.
            expect(result.stderr.split("\n")[0]).toBe(
                "engine self-check failed: CHROMIUM_PATH does not point at an existing file (ENGINE_SELF_CHECK=0 skips this check)",
            );
            expect(result.stdout).not.toContain("engine ready");
        },
        CHILD_LIMIT_MS + 30_000,
    );
});
