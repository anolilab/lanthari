import { describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SHELL = "/home/dev/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell";

const existing =
    (...paths: string[]) =>
    (path: string): boolean =>
        paths.includes(path) || paths.some((known) => known.startsWith(`${path}/`));

describe("finding a local browser", () => {
    it("uses CHROMIUM_PATH when it is set, without looking further", () => {
        expect(findLocalBrowser({ env: { CHROMIUM_PATH: "/opt/browser" }, exists: () => false })).toBe("/opt/browser");
    });

    it("finds Chrome on macOS", () => {
        expect(findLocalBrowser({ env: {}, exists: existing(CHROME), platform: "darwin" })).toBe(CHROME);
    });

    it("finds Chromium on Linux", () => {
        expect(findLocalBrowser({ env: {}, exists: existing("/usr/bin/chromium"), platform: "linux" })).toBe("/usr/bin/chromium");
    });

    it("falls back to the newest headless shell that Playwright downloaded", () => {
        const folders: Record<string, string[]> = {
            "/home/dev/.cache/ms-playwright": ["chromium_headless_shell-1200", "chromium_headless_shell-1254", "ffmpeg-1013"],
            "/home/dev/.cache/ms-playwright/chromium_headless_shell-1200": ["chrome-headless-shell-linux64"],
            "/home/dev/.cache/ms-playwright/chromium_headless_shell-1254": ["INSTALLATION_COMPLETE", "chrome-headless-shell-linux64"],
        };

        expect(
            findLocalBrowser({
                env: {},
                exists: (path) => Object.hasOwn(folders, path) || path === SHELL,
                home: "/home/dev",
                list: (directory) => folders[directory] ?? [],
                platform: "linux",
            }),
        ).toBe(SHELL);
    });

    it("returns undefined when there is no browser", () => {
        expect(findLocalBrowser({ env: {}, exists: () => false, home: "/nowhere", platform: "linux" })).toBeUndefined();
        expect(findLocalBrowser({ env: {}, exists: () => false, platform: "freebsd" })).toBeUndefined();
    });
});
