import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * A browser the engine starts or connects to must be one that sits behind the pinning proxy (`capture/browser-source.ts` adds the flags, and refuses a remote browser while pinning is on). A
 * second place that calls `chromium.launch` or `connectOverCDP` would be a browser nobody pinned, so no source outside the allow list may. Tests are not scanned: they start browsers of their own, on this machine, for fixtures.
 */
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const ROOTS = ["../../src", "../../apps/service/lunora", "../../apps/service/src", "../../apps/service/scripts"];
const SKIPPED_FOLDERS = /^(?:node_modules|_generated|dist|\.output)$/u;
const SOURCE = /\.[cm]?[jt]sx?$/u;
const TEST_OR_DECLARATION = /\.(?:test|d)\.[cm]?[jt]sx?$/u;
const BROWSER_START = /\b(?:chromium|firefox|webkit)\s*\.\s*(?:connect|connectOverCDP|launch|launchPersistentContext|launchServer)\s*\(|\bconnectOverCDP\s*\(/u;
/** A value import of the browser library (a type import is erased and reaches no browser), a dynamic import of it, or a `require` of it: whatever imports the library can start a browser by a name the pattern above does not know. */
const LIBRARY_IMPORT =
    /^\s*import\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']playwright(?:-core)?["']|\bimport\s*\(\s*["']playwright(?:-core)?["']\s*\)|\brequire\s*\(\s*["']playwright(?:-core)?["']\s*\)/mu;
/** A proxy given to the browser by the library's own option, which would replace the pinning proxy's flags (`newContext({ proxy })`, `launch({ proxy })`). */
const PROXY_OPTION = /\bnewContext\s*\([^)]*\bproxy\s*:|\bproxy\s*:\s*\{[^}]*\bserver\s*:/su;
/** Paths relative to the repository root: the one place that starts a browser. */
const ALLOWED = ["src/lib/site-check/capture/browser-source.ts"];

const sourcesUnder = (path: string): string[] => {
    if (!statSync(path).isDirectory()) {
        return SOURCE.test(path) && !TEST_OR_DECLARATION.test(path) ? [path] : [];
    }

    return readdirSync(path).flatMap((entry) => (SKIPPED_FOLDERS.test(entry) ? [] : sourcesUnder(`${path}/${entry}`)));
};

const root = here("../..").replace(/\/$/u, "");

describe("who starts a browser", () => {
    const files = ROOTS.flatMap((path) => sourcesUnder(here(path)));
    const relative = (file: string): string => file.slice(root.length + 1);

    it("looks at the engine's sources and the service's", () => {
        expect(files.some((file) => file.endsWith("src/server/engine-server.ts"))).toBe(true);
        expect(files.some((file) => file.endsWith("apps/service/lunora/runs.ts"))).toBe(true);
    });

    it("is the browser source alone: no other file launches a browser or connects to one", () => {
        const found = files.filter((file) => BROWSER_START.test(readFileSync(file, "utf8"))).map((file) => relative(file));

        expect(found.filter((file) => !ALLOWED.includes(file))).toStrictEqual([]);
    });

    it("is the browser source alone that imports the browser library as a value", () => {
        const found = files.filter((file) => LIBRARY_IMPORT.test(readFileSync(file, "utf8"))).map((file) => relative(file));

        expect(found.filter((file) => !ALLOWED.includes(file))).toStrictEqual([]);
    });

    it("gives no browser a proxy of the library's own, which would replace the pinning proxy", () => {
        const found = files.filter((file) => PROXY_OPTION.test(readFileSync(file, "utf8"))).map((file) => relative(file));

        expect(found).toStrictEqual([]);
    });

    it("finds the allowed file, so the list cannot go stale", () => {
        expect(files.map((file) => relative(file))).toStrictEqual(expect.arrayContaining(ALLOWED));
        expect(files.filter((file) => relative(file) === ALLOWED[0]).every((file) => BROWSER_START.test(readFileSync(file, "utf8")))).toBe(true);
    });

    it("recognises an import of the library and a proxy option when there is one", () => {
        expect(LIBRARY_IMPORT.test('import { chromium } from "playwright-core";')).toBe(true);
        expect(LIBRARY_IMPORT.test('import playwright from "playwright";')).toBe(true);
        expect(LIBRARY_IMPORT.test('const { chromium } = await import("playwright-core");')).toBe(true);
        expect(LIBRARY_IMPORT.test('const playwright = require("playwright-core");')).toBe(true);
        expect(LIBRARY_IMPORT.test('import type { Browser } from "playwright-core";')).toBe(false);
        expect(PROXY_OPTION.test('const context = await browser.newContext({ proxy: { server: "socks5://x" } });')).toBe(true);
        expect(PROXY_OPTION.test('chromium.launch({ proxy: {\n server: "http://p" } })')).toBe(true);
        expect(PROXY_OPTION.test("const proxy = startProxy(); newContext(options)")).toBe(false);
    });

    it("recognises a launch when there is one", () => {
        expect(BROWSER_START.test("const browser = await chromium.launch({ headless: true });")).toBe(true);
        expect(BROWSER_START.test("return chromium.connectOverCDP(endpoint);")).toBe(true);
        expect(BROWSER_START.test("await playwright.chromium . launchPersistentContext(dir)")).toBe(true);
        expect(BROWSER_START.test("await firefox.launch()")).toBe(true);
        expect(BROWSER_START.test("const source = createBrowserSource();")).toBe(false);
    });
});
