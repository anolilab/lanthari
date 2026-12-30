import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";

import { BASE, serverUp } from "./harness";

/*
 * The pages render in a real browser, not only answer over HTTP: a fetch gets 200 before the client renders, so an error
 * thrown while rendering (a removed auth client toggle once broke sign-in that way) is caught only here.
 */

const up = await serverUp();
const BROWSERS = [
    process.env["CHROMIUM_PATH"],
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].filter((path): path is string => typeof path === "string" && path !== "");
const executablePath = BROWSERS.find((path) => existsSync(path));

describe.skipIf(!up)("pages render in a browser (real dev worker)", () => {
    it("has a browser to render with", () => {
        expect(executablePath, `no Chrome or Chromium found; set CHROMIUM_PATH (looked at ${BROWSERS.join(", ")})`).toBeDefined();
    });

    it.each(["/", "/auth/sign-in", "/auth/sign-up", "/check"])("%s renders without an error", async (path) => {
        const browser = await chromium.launch({ executablePath, headless: true });

        try {
            const page = await browser.newPage();
            const errors: string[] = [];

            page.on("pageerror", (error) => errors.push(String(error)));
            // `load`, not `networkidle`: the free check page keeps a connection to its bot check open.
            await page.goto(`${BASE}${path}`, { waitUntil: "load" });
            await page.waitForTimeout(2000);

            expect(errors, errors.join("\n")).toStrictEqual([]);
            expect(await page.getByText("Something went wrong").count()).toBe(0);

            if (path.startsWith("/auth/sign-")) {
                await expect(page.locator('input[name="email"]').isVisible()).resolves.toBe(true);
            }
        } finally {
            await browser.close();
        }
    }, 60_000);
});
