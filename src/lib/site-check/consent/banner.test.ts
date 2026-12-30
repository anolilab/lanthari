/* eslint-disable no-secrets/no-secrets -- the long strings are hand-written HTML, not secrets */
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";

import type { Browser, BrowserContext, Page } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBannerDriver } from "@/lib/site-check/consent/banner";
import type { BannerDriver } from "@/lib/site-check/consent/driver";

/**
 * These tests drive a real Chromium against pages served from this machine. They are skipped when no browser is found:
 * `CHROMIUM_PATH` names one, or Chrome, Chromium or a Playwright headless shell is installed. The pages are hand-written: each matches one simple rule of the rule library, chosen for its generic
 * name and click-only steps. They never reach a real site.
 */

const chromiumPath = findLocalBrowser();

const SETS_COOKIE = (value: string) => `document.cookie='cookies-state=${value};path=/'`;

/** A banner the library's "cookie-bar-frame" rule matches: it needs `#decline` and `#accept-all` inside `.cookie-bar-frame`. */
const cookieBar = ({ frameStyle = "", onAccept = "", onDecline = "" } = {}): string =>
    `<!doctype html><meta charset="utf-8"><title>page</title><body><p>The page itself.</p>
<div id="cookie-bar"><div class="cookie-bar-frame" style="${frameStyle}"><p>We use cookies.</p>
<button id="decline" onclick="${onDecline}">Reject</button><button id="accept-all" onclick="${onAccept}">Accept</button></div></div></body>`;

const barRemoval = "document.getElementById('cookie-bar').remove()";

/** A banner the library's "cookie-consent-spice" rule matches by its bar alone; its reject button is left out. */
const barWithoutReject = `<!doctype html><meta charset="utf-8"><title>page</title><body><p>The page itself.</p>
<div class="spicy-consent-bar"><p>We use cookies.</p>
<button class="spicy-consent-bar__action-accept" onclick="${barRemoval}">Accept</button></div></body>`;

/** A banner that looks like one to a reader but matches no rule. */
const lookalike = `<!doctype html><meta charset="utf-8"><title>page</title><body><p>The page itself.</p>
<div id="notice-7f3a91"><p>Wir verwenden Cookies.</p><button>Alle ablehnen</button><button>Alle akzeptieren</button></div></body>`;

const plain = `<!doctype html><meta charset="utf-8"><title>page</title><body><p>The page itself.</p></body>`;

interface Route {
    body: (request: IncomingMessage) => string;
    headers?: Record<string, string>;
}

const routes: Record<string, Route> = {
    "/banner": { body: () => cookieBar({ onAccept: `${SETS_COOKIE("accept")};${barRemoval}`, onDecline: `${SETS_COOKIE("decline")};${barRemoval}` }) },
    "/csp": {
        body: () => cookieBar(),
        headers: { "Content-Security-Policy": "default-src 'self'; script-src 'self'" },
    },
    "/hidden": { body: () => cookieBar({ frameStyle: "display:none" }) },
    "/lookalike": { body: () => lookalike },
    "/no-reject": { body: () => barWithoutReject },
    "/none": { body: () => plain },
    // The choice reloads the page, as many banners do; the reloaded page has no banner.
    "/reloads": {
        body: (request) =>
            request.headers.cookie?.includes("cookies-state=")
                ? plain
                : cookieBar({ onAccept: `${SETS_COOKIE("accept")};location.reload()`, onDecline: `${SETS_COOKIE("decline")};location.reload()` }),
    },
};

const handle = (request: IncomingMessage, response: ServerResponse): void => {
    const route = routes[request.url ?? ""];

    if (!route) {
        response.writeHead(404).end();

        return;
    }

    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...route.headers }).end(route.body(request));
};

describe.skipIf(!chromiumPath)("banner driver in a browser", () => {
    let server: Server;
    let origin: string;
    let browser: Browser;
    let driver: BannerDriver;

    beforeAll(async () => {
        // Short limits keep a failing test from waiting on the rule library's own, longer, retries.
        driver = createBannerDriver({ actionTimeoutMs: 8000, detectTimeoutMs: 5000 });
        server = createServer(handle);
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        origin = `http://127.0.0.1:${String(address.port)}`;
        browser = await chromium.launch({ ...(chromiumPath && { executablePath: chromiumPath }), headless: true });
    }, 30_000);

    afterAll(async () => {
        await browser.close();
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
    });

    const open = async (path: string): Promise<{ context: BrowserContext; page: Page }> => {
        const context = await browser.newContext();
        const page = await context.newPage();

        await page.goto(`${origin}${path}`);

        return { context, page };
    };

    describe("detect", () => {
        it("recognises a banner and reports that it is visible", async () => {
            const { context, page } = await open("/banner");

            await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: true, tool: "cookie-bar-frame", visible: true });

            await context.close();
        }, 30_000);

        it("recognises a banner that is in the page but not shown", async () => {
            const { context, page } = await open("/hidden");

            await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: true, tool: "cookie-bar-frame", visible: false });

            await context.close();
        }, 30_000);

        it("does not recognise a banner no rule matches, however much it looks like one", async () => {
            const { context, page } = await open("/lookalike");

            await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: false, visible: false });

            await context.close();
        }, 30_000);

        it("finds nothing on a page without a banner", async () => {
            const { context, page } = await open("/none");

            await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: false, visible: false });

            await context.close();
        }, 30_000);

        it("changes nothing on the page", async () => {
            const { context, page } = await open("/banner");

            await driver.detect(page);

            await expect(page.locator("#cookie-bar").count()).resolves.toBe(1);
            await expect(context.cookies()).resolves.toHaveLength(0);

            await context.close();
        }, 30_000);

        it("runs on a page with a strict content security policy", async () => {
            const { context, page } = await open("/csp");

            await expect(driver.detect(page)).resolves.toMatchObject({ recognised: true, tool: "cookie-bar-frame", visible: true });

            await context.close();
        }, 30_000);
    });

    describe("reject", () => {
        it("clicks the reject button and reports the rule's click count", async () => {
            const { context, page } = await open("/banner");

            await expect(driver.reject(page)).resolves.toStrictEqual({ clicks: 1, done: true });
            await expect(page.locator("#cookie-bar").count()).resolves.toBe(0);
            await expect(context.cookies()).resolves.toMatchObject([{ name: "cookies-state", value: "decline" }]);

            await context.close();
        }, 30_000);

        it("reports the outcome when the choice reloads the page", async () => {
            const { context, page } = await open("/reloads");

            await expect(driver.reject(page)).resolves.toStrictEqual({ clicks: 1, done: true });
            await expect(context.cookies()).resolves.toMatchObject([{ name: "cookies-state", value: "decline" }]);

            await context.close();
        }, 30_000);

        it("answers a banner it found with detect, on the same page", async () => {
            const { context, page } = await open("/banner");

            await expect(driver.detect(page)).resolves.toMatchObject({ recognised: true, visible: true });
            await expect(driver.reject(page)).resolves.toStrictEqual({ clicks: 1, done: true });

            await context.close();
        }, 30_000);

        it("says the banner is gone when asked a second time", async () => {
            const { context, page } = await open("/banner");

            await driver.reject(page);

            await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "not-visible" });

            await context.close();
        }, 30_000);

        it("does not guess at a banner no rule matches", async () => {
            const { context, page } = await open("/lookalike");
            const started = Date.now();

            await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "not-recognised" });
            expect(Date.now() - started).toBeLessThan(10_000);
            await expect(page.locator("#notice-7f3a91").count()).resolves.toBe(1);

            await context.close();
        }, 30_000);

        it("gives up within its time limit on a banner whose reject button is missing", async () => {
            const { context, page } = await open("/no-reject");
            const started = Date.now();
            const outcome = await driver.reject(page);

            // The rule waits ten seconds for a button by default, longer than the limit here, so the usual answer is
            // `timeout`; a rule that gives up first reports `rule-failed`. Either way nothing was answered.
            expect(outcome.done).toBe(false);
            expect(["rule-failed", "timeout"]).toContain(outcome.reason);
            expect(outcome.clicks).toBeUndefined();
            expect(Date.now() - started).toBeLessThan(12_000);

            await context.close();
        }, 30_000);

        it("reports the rule's failure when the limit leaves it time to give up", async () => {
            const patient = createBannerDriver({ actionTimeoutMs: 25_000, detectTimeoutMs: 5000 });
            const { context, page } = await open("/no-reject");

            await expect(patient.reject(page)).resolves.toStrictEqual({ done: false, reason: "rule-failed" });

            await context.close();
        }, 40_000);

        it("reports that there is nothing to reject on a page without a banner", async () => {
            const { context, page } = await open("/none");

            await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "not-recognised" });

            await context.close();
        }, 30_000);
    });

    describe("accept", () => {
        it("clicks the accept button and reports the rule's click count", async () => {
            const { context, page } = await open("/banner");

            await expect(driver.accept(page)).resolves.toStrictEqual({ clicks: 1, done: true });
            await expect(page.locator("#cookie-bar").count()).resolves.toBe(0);
            await expect(context.cookies()).resolves.toMatchObject([{ name: "cookies-state", value: "accept" }]);

            await context.close();
        }, 30_000);

        it("accepts a banner whose reject button is missing", async () => {
            const { context, page } = await open("/no-reject");

            await expect(driver.accept(page)).resolves.toStrictEqual({ clicks: 1, done: true });

            await context.close();
        }, 30_000);

        it("reports the outcome when the choice reloads the page", async () => {
            const { context, page } = await open("/reloads");

            await expect(driver.accept(page)).resolves.toStrictEqual({ clicks: 1, done: true });

            await context.close();
        }, 30_000);
    });

    it("says a check could not run, rather than that there is no banner, when the page is gone", async () => {
        const { context, page } = await open("/banner");

        await page.close();

        await expect(driver.detect(page)).resolves.toStrictEqual({ reason: "unavailable", recognised: false, visible: false });
        await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "unavailable" });

        await context.close();
    }, 30_000);

    it("answers an accept after a reject that timed out, without taking the old order's late result for it", async () => {
        const { context, page } = await open("/no-reject");

        // The reject outlasts the limit; the rule keeps waiting for its button in the page and fails after ten seconds.
        const rejected = await driver.reject(page);

        expect(rejected.done).toBe(false);

        // No click count: the library's counter is cumulative in the document and already counted the failed order.
        await expect(driver.accept(page)).resolves.toStrictEqual({ done: true });

        await context.close();
    }, 40_000);

    it("keeps pages apart: a banner on one page does not show on another", async () => {
        const first = await open("/banner");
        const second = await open("/none");

        await expect(driver.detect(second.page)).resolves.toStrictEqual({ recognised: false, visible: false });
        await expect(driver.detect(first.page)).resolves.toMatchObject({ recognised: true });

        await first.context.close();
        await second.context.close();
    }, 30_000);
});
