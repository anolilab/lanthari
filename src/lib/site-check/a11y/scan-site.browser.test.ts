/* eslint-disable no-secrets/no-secrets -- the long strings are hand-written HTML, not secrets */
import type { Server } from "node:http";
import { createServer } from "node:http";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import accessibilityScanFromTicket from "@/lib/site-check/a11y/from-ticket";
import { scanBatch, scanSample } from "@/lib/site-check/a11y/scan-site.server";
import { openAccessibilityTicket, sealAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import type { HttpScan } from "@/lib/site-check/http-types";
import { buildReport } from "@/lib/site-check/report/model";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import { HTML_HEADERS } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * The accessibility path end to end, without the server function: a hand-written site on 127.0.0.1 is scanned in a real
 * browser, the scan is sealed into a ticket, opened again, judged by the accessibility rules and built into a report.
 * Also that an address the guard refuses is never loaded, and that a page which leaves for another site is not scanned.
 */

const chromiumPath = findLocalBrowser();
const SECRET = "test-secret-with-more-than-thirty-two-characters";
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost";
const isNumericLoopback = (hostname: string): boolean => hostname === "127.0.0.1";

/** The start page has an image without alternative text, which axe reports as a critical violation. */
const START = (): string => `<!doctype html><html lang="de"><head><title>Start</title></head><body>
<main><h1>Start</h1><img src="${PIXEL}"><p>Die Seite selbst.</p></main>
<footer><a href="/impressum">Impressum</a> <a href="/datenschutz">Datenschutz</a> <a href="/barrierefreiheit">Barrierefreiheit</a></footer></body></html>`;

/** A page that embeds a frame whose address the guard refuses: a private address that needs no network to be refused. */
const FRAMED = `<!doctype html><html lang="de"><head><title>Kontakt</title></head><body><main><h1>Kontakt</h1><p>Text.</p><iframe src="http://10.255.255.1/frame" title="Karte"></iframe></main></body></html>`;

const FINE = `<!doctype html><html lang="de"><head><title>Datenschutz</title></head><body><main><h1>Datenschutz</h1><p>Text.</p></main></body></html>`;

describe.skipIf(!chromiumPath)("the accessibility path of the site check", () => {
    let server: Server;
    let origin: string;
    const hits: string[] = [];

    /** What the page loader would have read: the start page, with the links the selection follows. */
    const httpScan = (): HttpScan => {
        return {
            origin,
            pages: [{ body: START(), finalUrl: `${origin}/`, headers: { ...HTML_HEADERS }, role: "start", status: 200, url: `${origin}/` }],
        };
    };

    /** The loader's scan of a start page that links to the contact page only. */
    const contactScan = (): HttpScan => {
        const start = `<!doctype html><html lang="de"><head><title>Start</title></head><body><main><h1>Start</h1></main><footer><a href="/kontakt">Kontakt</a></footer></body></html>`;

        return { origin, pages: [{ body: start, finalUrl: `${origin}/`, headers: { ...HTML_HEADERS }, role: "start", status: 200, url: `${origin}/` }] };
    };

    const run = async (isAllowed: (hostname: string) => boolean, load: () => HttpScan = httpScan): Promise<AccessibilityScan> => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const outcome = await scanSample(origin, {}, { allow: isAllowed, budgetMs: 60_000, load: async () => load(), settleMs: 200, source });

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        return outcome.scan;
    };

    beforeAll(async () => {
        server = createServer((request, response) => {
            const path = request.url ?? "";

            hits.push(path);

            if (path === "/impressum") {
                // A page that sends the browser to another host: another site for the guard and for the scan.
                response.writeHead(302, { Location: `http://localhost:${new URL(origin).port}/other` }).end();

                return;
            }

            if (path === "/barrierefreiheit") {
                // The information page moves inside the site: the scan must still be filed under the address that was linked.
                response.writeHead(302, { Location: "/de/barrierefreiheit" }).end();

                return;
            }

            if (path === "/late") {
                // Loaded fine, then it moves itself to a path the site's robots.txt closes to the check, during the wait after the load.
                response
                    .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                    .end(
                        `<!doctype html><html lang="de"><head><title>Late</title></head><body><main><h1>Late</h1><script>setTimeout(() => { location.href = "/closed"; }, 300);</script></main></body></html>`,
                    );

                return;
            }

            if (path === "/kontakt") {
                response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(FRAMED);

                return;
            }

            response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(path === "/" || path === "/de/barrierefreiheit" ? START() : FINE);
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

    beforeEach(() => {
        hits.length = 0;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
    });

    it("scans, seals, opens and judges a site, and a missing alternative text becomes a finding", async () => {
        const scan = await run(isLoopback);
        const ticket = sealAccessibilityTicket(SECRET, origin, scan) ?? "";
        const opened = openAccessibilityTicket(SECRET, ticket, { origin });

        expect(scan.pages.map((page) => [page.role, page.state, page.reason])).toStrictEqual([
            ["start", "scanned", undefined],
            ["legal", "not-scanned", "site-differs"],
            ["legal", "scanned", undefined],
            ["accessibility-information", "scanned", undefined],
        ]);
        expect(JSON.stringify(opened)).toBe(JSON.stringify(scan));

        const findings = runRules(accessibilityRules, opened ?? { ...scan, pages: [] });
        const report = buildReport(findings, { locale: "de", rules: accessibilityRules, scannedOn: "2026-11-28", site: "example.test" });
        const reported = report.groups.flatMap((entry) => entry.findings);

        expect(reported.find((finding) => finding.ruleId === "a11y-violation")?.state).toBe("found");
        // The information page was reached through a redirect and is still found under the address that was linked.
        expect(scan.pages.at(-1)?.url).toBe(scan.information.url);
        expect(findings.filter((finding) => finding.ruleId === "a11y-info-page-axe").map((finding) => finding.state)).toStrictEqual(["found"]);
        expect(report.coveredGroups).toContain("accessibility");
        // The page that went to another site is reported as not tested, with the reason, not as a page without findings.
        expect(findings.find((finding) => finding.ruleId === "a11y-page-not-scanned")?.values).toMatchObject({ reason: "site-differs" });
    }, 240_000);

    it("runs the probes on the first pages of the selection only, and the same pages are scanned without them", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const options = { allow: isLoopback, budgetMs: 120_000, load: async () => httpScan(), settleMs: 200, source };
        const capped = await scanSample(origin, {}, { ...options, probePages: 3 });
        const off = await scanSample(origin, {}, { ...options, probes: false });

        expect(capped.ok && capped.scan.pages.map((page) => [page.state, page.probes === undefined ? "none" : page.probes.focus.state])).toStrictEqual([
            ["scanned", "done"],
            ["not-scanned", "none"],
            ["scanned", "done"],
            ["scanned", "none"],
        ]);
        // The probes take nothing from what axe reads: the same pages are scanned, with the same results.
        expect(capped.ok && off.ok && JSON.stringify(capped.scan.pages.map((page) => [page.state, page.baseline.violations]))).toBe(
            off.ok && JSON.stringify(off.scan.pages.map((page) => [page.state, page.baseline.violations])),
        );
        expect(off.ok && off.scan.pages.every((page) => page.probes === undefined)).toBe(true);
    }, 240_000);

    it("runs the probes on the same pages with the same results when the pages are read 3 at a time", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const options = { allow: isLoopback, budgetMs: 120_000, load: async () => httpScan(), probePages: 3, settleMs: 200, source };
        const one = await scanSample(origin, { tabs: 1 }, options);
        const three = await scanSample(origin, { tabs: 3 }, options);
        const summary = (outcome: typeof one): unknown =>
            outcome.ok &&
            outcome.scan.pages.map((entry) => [
                entry.url,
                entry.state,
                entry.baseline.violations.map((violation) => violation.id),
                entry.probes === undefined ? "none" : [entry.probes.focus.state, entry.probes.reflow.state, entry.probes.spacing.state],
            ]);

        expect(summary(one)).toStrictEqual([
            [`${origin}/`, "scanned", ["image-alt"], ["done", "done", "done"]],
            [`${origin}/impressum`, "not-scanned", [], "none"],
            [`${origin}/datenschutz`, "scanned", [], ["done", "done", "done"]],
            [`${origin}/barrierefreiheit`, "scanned", ["image-alt"], "none"],
        ]);
        expect(summary(three)).toStrictEqual(summary(one));
    }, 240_000);

    it("does not use a scan whose start page is on another site than the loader's", async () => {
        const scan = await run(isLoopback);
        const ticket = sealAccessibilityTicket(SECRET, origin, scan) ?? "";
        const opened = accessibilityScanFromTicket(SECRET, origin, { accessibility: ticket }, "https://other.test/");

        expect(opened.notRun).toBe("site-differs");
        expect(runRules(accessibilityRules, opened).map((finding) => finding.ruleId)).not.toContain("a11y-violation");
    }, 240_000);

    it("never loads a page whose address the guard refuses, nor the address a redirect leads to", async () => {
        const scan = await run(isNumericLoopback);

        expect(scan.pages.map((page) => [page.role, page.state, page.reason])).toStrictEqual([
            ["start", "scanned", undefined],
            ["legal", "not-scanned", "blocked"],
            ["legal", "scanned", undefined],
            ["accessibility-information", "scanned", undefined],
        ]);
        expect(hits).not.toContain("/other");

        hits.length = 0;

        const refused = await run(() => false);

        expect(refused.pages.map((page) => [page.state, page.reason])).toStrictEqual([
            ["not-scanned", "blocked"],
            ["not-scanned", "blocked"],
            ["not-scanned", "blocked"],
            ["not-scanned", "blocked"],
        ]);
        expect(hits).toStrictEqual([]);
    }, 240_000);

    it("does not scan the browser's error page of a path the file closes, when a page moved itself there after it loaded", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const outcome = await scanBatch(
            origin,
            [`${origin}/late`, `${origin}/datenschutz`],
            {},
            {
                allow: isLoopback,
                budgetMs: 60_000,
                respectRobots: { isDocumentAllowed: async (url) => !url.endsWith("/closed") },
                robots: async () => () => true,
                settleMs: 1500,
                source,
            },
        );

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        expect(outcome.scan.pages.map((page) => [page.url.replace(origin, ""), page.state, page.reason])).toStrictEqual([
            ["/late", "not-scanned", "page-not-read"],
            ["/datenschutz", "scanned", undefined],
        ]);
        expect(hits).not.toContain("/closed");
    }, 90_000);

    it("scans a page whose frame the guard refuses, and only notes the frame", async () => {
        const scan = await run(isLoopback, contactScan);

        expect(scan.pages.map((page) => [page.role, page.state, page.reason])).toStrictEqual([
            ["start", "scanned", undefined],
            ["contact", "scanned", undefined],
        ]);
    }, 240_000);

    it("turns the pages that were not reached into pages that were not scanned when the time is up", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const outcome = await scanSample(origin, {}, { allow: isLoopback, budgetMs: 1500, load: async () => httpScan(), settleMs: 200, source });

        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.scan.pages.map((page) => [page.state, page.reason])).toStrictEqual([
            ["not-scanned", "deadline"],
            ["not-scanned", "deadline"],
            ["not-scanned", "deadline"],
            ["not-scanned", "deadline"],
        ]);
    }, 240_000);

    it("reports a missing browser and a start page that did not load as fixed errors", async () => {
        const noBrowser = createBrowserSource({ env: {}, findBrowser: () => undefined, isProd: true });
        const withBrowserMissing = scanSample(origin, {}, { budgetMs: 60_000, load: async () => httpScan(), source: noBrowser });
        const withoutStartPage = scanSample(
            origin,
            {},
            {
                budgetMs: 60_000,
                load: async () => {
                    return { origin, pages: [] };
                },
                source: noBrowser,
            },
        );

        await expect(withBrowserMissing).resolves.toStrictEqual({ error: "browser_unavailable", ok: false });
        await expect(withoutStartPage).resolves.toStrictEqual({ error: "load_failed", ok: false });
    }, 60_000);
});
