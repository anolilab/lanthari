/* eslint-disable @typescript-eslint/no-unsafe-type-assertion, @typescript-eslint/unbound-method -- fakes of the browser's objects, which are far larger than what the scan uses */
import type { Browser, BrowserContext, Page } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { scanSample } from "@/lib/site-check/a11y/scan-site.server";
import type { HttpScan } from "@/lib/site-check/http-types";
import { HTML_HEADERS } from "@/lib/site-check/rules/seo/fixtures";

const ORIGIN = "https://example.test";

const START = `<!doctype html><html lang="de"><head><title>Start</title></head><body><main><h1>Start</h1></main>
<footer><a href="/impressum">Impressum</a> <a href="/datenschutz">Datenschutz</a> <a href="/kontakt">Kontakt</a></footer></body></html>`;

const startPageWith = (status: number): HttpScan => {
    return { origin: ORIGIN, pages: [{ body: START, finalUrl: `${ORIGIN}/`, headers: { ...HTML_HEADERS }, role: "start", status, url: `${ORIGIN}/` }] };
};

/** A browser that does not allow protocol sessions, as a hosted one may not. */
const withoutProtocolSessions = () => {
    const page = { on: vi.fn() } as unknown as Page;
    const context = {
        addInitScript: vi.fn(),
        browser: () => null,
        close: vi.fn(),
        newCDPSession: async () => {
            throw new Error("Protocol error: sessions are not allowed");
        },
        newPage: async () => page,
        on: vi.fn(),
        route: vi.fn(),
        routeWebSocket: vi.fn(),
    } as unknown as BrowserContext;
    const browser = { close: vi.fn(), newContext: vi.fn(async () => context) } as unknown as Browser;

    return { browser, context };
};

describe("scanSample without a browser that can be guarded", () => {
    it("ends the scan once as no browser, without trying every selected page", async () => {
        const { browser, context } = withoutProtocolSessions();
        const outcome = await scanSample(
            ORIGIN,
            {},
            {
                budgetMs: 60_000,
                load: async () => startPageWith(200),
                resolve: async () => [{ address: "93.184.216.34" }],
                source: { open: async () => browser },
            },
        );

        expect(outcome).toStrictEqual({ error: "browser_unavailable", ok: false });
        expect(browser.newContext).toHaveBeenCalledTimes(1);
        expect(context.close).toHaveBeenCalledWith();
        expect(browser.close).toHaveBeenCalledTimes(1);
    });
});

describe("scanSample with a start page that did not load", () => {
    it.each([403, 404, 503])("reports a start page answered with %i as a page that did not load, and opens no browser", async (status) => {
        const open = vi.fn(async () => withoutProtocolSessions().browser);
        const outcome = await scanSample(ORIGIN, {}, { budgetMs: 60_000, load: async () => startPageWith(status), source: { open } });

        expect(outcome).toStrictEqual({ error: "load_failed", ok: false });
        expect(open).not.toHaveBeenCalled();
    });
});
