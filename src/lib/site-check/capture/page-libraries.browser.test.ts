import type { Browser } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { collectLibraries } from "@/lib/site-check/capture/page-libraries";
import { PAGE_LIBRARIES } from "@/lib/site-check/data/page-libraries";
import type { CapturedLibrary } from "@/lib/site-check/snapshot";

/** The reader in a real browser, on pages that define the globals the way each library does. No request leaves the machine. */
const chromiumPath = findLocalBrowser();

describe.skipIf(chromiumPath === undefined)("collectLibraries in a browser", () => {
    let browser: Browser;

    beforeAll(async () => {
        browser = await chromium.launch({ headless: true, ...(chromiumPath !== undefined && { executablePath: chromiumPath }) });
    }, 60_000);

    afterAll(async () => {
        await browser.close();
    });

    const read = async (script: string): Promise<CapturedLibrary[]> => {
        const page = await browser.newPage();

        try {
            await page.setContent(`<!doctype html><title>x</title><script>${script}</script>`);

            return await page.evaluate(collectLibraries, PAGE_LIBRARIES);
        } finally {
            await page.close();
        }
    };

    it("reads jQuery, a Bootstrap 3 plugin and AngularJS from their globals", async () => {
        const script = `window.jQuery = function () {}; jQuery.fn = { jquery: "1.12.4 -ajax", tooltip: function () {} };
            jQuery.fn.tooltip.Constructor = { VERSION: "3.3.7" }; window.angular = { version: { full: "1.8.2" } };`;

        await expect(read(script)).resolves.toStrictEqual([
            { library: "jQuery", version: "1.12.4" },
            { library: "Bootstrap", version: "3.3.7" },
            { library: "AngularJS", version: "1.8.2" },
        ]);
    });

    it("reads Bootstrap 5 from its own global", async () => {
        await expect(read(`window.bootstrap = { Tooltip: { VERSION: "5.3.3" } };`)).resolves.toStrictEqual([{ library: "Bootstrap", version: "5.3.3" }]);
    });

    it("tells Lodash and Underscore apart, which share a global", async () => {
        await expect(read(`window._ = { VERSION: "4.17.15", runInContext: function () {} };`)).resolves.toStrictEqual([
            { library: "Lodash", version: "4.17.15" },
        ]);
        await expect(read(`window._ = { VERSION: "1.8.3" };`)).resolves.toStrictEqual([{ library: "Underscore", version: "1.8.3" }]);
    });

    it("reads Next.js only on a page it built, and Angular from its attribute", async () => {
        await expect(read(`window.next = { version: "14.1.0" };`)).resolves.toStrictEqual([]);
        await expect(read(`window.next = { version: "14.1.0" }; window.__next_f = [];`)).resolves.toStrictEqual([{ library: "Next.js", version: "14.1.0" }]);
        await expect(read(`document.documentElement.setAttribute("ng-version", "17.3.1");`)).resolves.toStrictEqual([
            { library: "Angular", version: "17.3.1" },
        ]);
    });

    it("takes nothing from a page without them, from jQuery UI's tooltip, from odd values or from a getter that throws", async () => {
        await expect(read("")).resolves.toStrictEqual([]);
        await expect(
            read(`window.jQuery = { fn: { jquery: 3, tooltip: function () {} } }; window.angular = { version: { full: "next" } };`),
        ).resolves.toStrictEqual([]);
        await expect(read(`Object.defineProperty(window, "jQuery", { get: function () { throw new Error("no"); } });`)).resolves.toStrictEqual([]);
    });
});
