/* eslint-disable unicorn/prefer-https -- the pages under test load things over plain http on purpose */
import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { itemOf, watchMixedContent } from "@/lib/site-check/capture/mixed-content";
import { openTicket, sealTicket } from "@/lib/site-check/capture/ticket";
import { captured, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

/**
 * A real Chromium, with the page served from memory under an https address, so no certificate and no network are needed. Skipped when
 * no browser is found. Chrome blocks the script, the stylesheet and the frame, upgrades the image and blocks the `srcset` image, and
 * reports each as a mixed-content issue with the address the page asked for and whether it blocked or upgraded it.
 */

const chromiumPath = findLocalBrowser();

const PAGE = `<!doctype html><html><body><h1>x</h1>
<script src="http://cdn.test/a.js"></script><img src="http://cdn.test/i.png"><iframe src="http://cdn.test/f.html"></iframe>
<link rel="stylesheet" href="http://cdn.test/s.css"><img srcset="http://cdn.test/s1.png 1x">
<script>var s=document.createElement("script");s.src="http://cdn.test/dyn.js";document.body.append(s)</script>
<img src="http://cdn.test/i.png"></body></html>`;

describe.skipIf(chromiumPath === undefined)("mixed content as the browser reports it", () => {
    it("lists what an https page loads over http, what a script added too, and each address once", async () => {
        const browser = await chromium.launch({ ...(chromiumPath !== undefined && { executablePath: chromiumPath }), headless: true });

        try {
            const context = await browser.newContext();
            const page = await context.newPage();

            await context.route("**/*", async (route) => {
                await (route.request().url() === "https://mixed.test/"
                    ? route.fulfill({ body: PAGE, contentType: "text/html" })
                    : route.fulfill({ body: "", status: 200 }));
            });

            const watch = await watchMixedContent(await context.newCDPSession(page));

            await page.goto("https://mixed.test/");
            await expect.poll(() => watch.items().length, { timeout: 10_000 }).toBeGreaterThanOrEqual(6);

            const urls = watch.items().map((item) => `${item.kind} ${item.url}${item.isBlocked ? " (blocked)" : " (upgraded)"}`);

            // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
            expect([...urls].sort((a, b) => a.localeCompare(b, "en"))).toStrictEqual([
                "iframe http://cdn.test/f.html (blocked)",
                "img http://cdn.test/i.png (upgraded)",
                "img http://cdn.test/s1.png (blocked)",
                "script http://cdn.test/a.js (blocked)",
                "script http://cdn.test/dyn.js (blocked)",
                "stylesheet http://cdn.test/s.css (blocked)",
            ]);
        } finally {
            await browser.close();
        }
    }, 60_000);
});

describe("mixed-content issues", () => {
    const issue = (resourceType: string, insecureURL: string, mainResourceURL = "https://example.test/", resolutionStatus = "MixedContentBlocked") => {
        return {
            issue: { code: "MixedContentIssue", details: { mixedContentIssueDetails: { insecureURL, mainResourceURL, resolutionStatus, resourceType } } },
        };
    };

    it("keeps the kinds a rule judges, on an https page, and nothing else", () => {
        expect(itemOf(issue("Script", "http://a.test/a.js"))).toStrictEqual({ isBlocked: true, kind: "script", url: "http://a.test/a.js" });
        expect(itemOf(issue("Frame", "http://a.test/f"))).toStrictEqual({ isBlocked: true, kind: "iframe", url: "http://a.test/f" });
        expect(itemOf(issue("Image", "http://a.test/i.png", "https://example.test/", "MixedContentAutomaticallyUpgraded"))).toStrictEqual({
            isBlocked: false,
            kind: "img",
            url: "http://a.test/i.png",
        });
        expect(itemOf(issue("Font", "http://a.test/f.woff"))).toBeUndefined();
        expect(itemOf(issue("Script", "http://a.test/a.js", "http://example.test/"))).toBeUndefined();
        expect(itemOf({ issue: { code: "CookieIssue" } })).toBeUndefined();
    });

    it("goes through a ticket, so the judging request sees what the browser step saw", () => {
        const secret = "test-secret-with-more-than-thirty-two-characters";
        const mixedContent = [{ kind: "script" as const, url: "http://a.test/a.js" }];
        const ticket =
            sealTicket(secret, "https://example.test", { banner: { isRecognised: true }, capture: captured("none", [makeSnapshot({ mixedContent })]) }) ?? "";
        const opened = openTicket(secret, ticket, { origin: "https://example.test", state: "none" });

        expect(opened?.capture.status === "captured" ? opened.capture.snapshots[0]?.mixedContent : undefined).toStrictEqual(mixedContent);
    });
});
