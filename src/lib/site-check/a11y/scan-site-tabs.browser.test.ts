import type { Server } from "node:http";
import { createServer } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { scanBatch } from "@/lib/site-check/a11y/scan-site.server";
import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";

/**
 * Pages read side by side in a real browser: a hand-written site of twelve pages on 127.0.0.1 is scanned from a list of addresses with one tab and
 * with three. The same pages are scanned with the same results, and three tabs take clearly less time. Every response is held back for a moment, so
 * the saving comes from waiting on the site, as on a real one, and not from how fast this machine renders.
 */

const chromiumPath = findLocalBrowser();
const PAGES = 12;
const RESPONSE_DELAY_MS = 1000;

const page = (number: number): string =>
    `<!doctype html><html lang="de"><head><title>Seite ${String(number)}</title></head><body><main><h1>Seite ${String(number)}</h1>${number % 2 === 0 ? '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">' : "<p>Text.</p>"}</main></body></html>`;

describe.skipIf(!chromiumPath)("the accessibility scan with several tabs", () => {
    let server: Server;
    let origin: string;

    const run = async (tabs: number): Promise<{ attempted: string[]; ms: number; scan: AccessibilityScan }> => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const pages = Array.from({ length: PAGES }, (_value, index) => `${origin}/page-${String(index)}`);
        const started = Date.now();
        const outcome = await scanBatch(
            origin,
            pages,
            { tabs },
            {
                allow: (hostname) => hostname === "127.0.0.1",
                budgetMs: 120_000,
                probes: false,
                robots: async () => () => true,
                settleMs: 100,
                source,
            },
        );

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        return { attempted: outcome.attempted, ms: Date.now() - started, scan: outcome.scan };
    };

    beforeAll(async () => {
        server = createServer((request, response) => {
            const number = Number((request.url ?? "").replace("/page-", ""));

            setTimeout(() => {
                response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page(number));
            }, RESPONSE_DELAY_MS);
        });
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        origin = `http://127.0.0.1:${String(address.port)}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
    });

    it("scans the same twelve pages with the same results with 3 tabs as with 1, and is clearly faster", async () => {
        const one = await run(1);
        const three = await run(3);
        const summary = (scan: AccessibilityScan): unknown =>
            scan.pages.map((entry) => [entry.url, entry.role, entry.state, entry.reason, entry.baseline.violations.map((violation) => violation.id)]);

        expect(one.scan.pages).toHaveLength(PAGES);
        expect(one.scan.pages.every((entry) => entry.state === "scanned")).toBe(true);
        expect(one.attempted).toStrictEqual(one.scan.pages.map((entry) => entry.url));
        expect(three.attempted).toStrictEqual(one.attempted);
        expect(summary(three.scan)).toStrictEqual(summary(one.scan));
        // Even pages have an image without alternative text: it is found on the same pages either way.
        expect(one.scan.pages.filter((entry) => entry.baseline.violations.length > 0)).toHaveLength(PAGES / 2);
        // A loose margin: the plan measured 2.7 times the pages with 3 contexts; a busy machine must not fail this.
        expect(three.ms).toBeLessThan(one.ms * 0.8);
    }, 240_000);
});
