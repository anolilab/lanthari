import type { Server } from "node:http";
import { createServer } from "node:http";

import type { Browser } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { BASELINE_TAGS, computeCoverage, criteriaOfRule, WCAG22_TAGS } from "@/lib/site-check/a11y/coverage";
import { AXE_VERSION, ruleMetadata, scanPage } from "@/lib/site-check/a11y/run.server";

/**
 * The runner against hand-written pages served from 127.0.0.1 and a local Chrome. Skipped when there is none. The pages
 * are loaded straight into the browser: the runner takes a loaded page, so no address guard is involved here.
 */

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const BROKEN = `<!doctype html><html><head><title>Broken</title>
<style>body{background:#fff} .pale{color:#bbb}</style></head><body>
<main><h1>Broken page</h1>
<img src="${PIXEL}">
<p class="pale">Pale grey text on white.</p></main></body></html>`;

const FINE = `<!doctype html><html lang="en"><head><title>Fine</title></head><body>
<main><h1>Fine page</h1><p>Some plain text.</p></main></body></html>`;

/** An inline script that would set a marker, so a test can see whether the policy was live. */
const CSP_PAGE = `<!doctype html><html lang="en"><head><title>Policy</title>
<script>window.inlineRan = true;</script></head><body><main><h1>Policy</h1>
<img src="${PIXEL}"></main></body></html>`;

/** Twelve images without alt text, each with a 400-character attribute, so the cuts on nodes and text can be seen. */
const MANY = `<!doctype html><html lang="en"><head><title>Many</title></head><body><main><h1>Many</h1>${Array.from(
    { length: 12 },
    (_unused, index) => `<img src="${PIXEL}" class="${String(index)}${"x".repeat(400)}">`,
).join("")}</main></body></html>`;

const PAGES: Record<string, { body: string; headers?: Record<string, string> }> = {
    "/broken": { body: BROKEN },
    "/csp": { body: CSP_PAGE, headers: { "content-security-policy": "script-src 'none'" } },
    "/fine": { body: FINE },
    "/many": { body: MANY },
};

// eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
const sorted = (ids: ReadonlyArray<string>): string[] => [...ids].sort((a, b) => a.localeCompare(b));

const VERSION = /^\d+\.\d+\.\d+$/;

const executablePath = findLocalBrowser();

const launchOptions = { args: ["--no-sandbox"], headless: true, ...(executablePath !== undefined && { executablePath }) };

describe.skipIf(executablePath === undefined)("scanPage in a local browser", () => {
    const state: { browser?: Browser; origin: string; server?: Server } = { origin: "" };

    beforeAll(async () => {
        const server = createServer((request, response) => {
            const entry = PAGES[request.url ?? ""];

            response.writeHead(entry ? 200 : 404, { "content-type": "text/html; charset=utf-8", ...entry?.headers });
            response.end(entry?.body ?? "");
        });
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });
        const address = server.address();

        state.origin = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
        state.server = server;
        state.browser = await chromium.launch(launchOptions);
    }, 120_000);

    afterAll(async () => {
        await state.browser?.close();
        await new Promise<void>((resolve) => {
            state.server?.close(() => {
                resolve();
            });
            state.server?.closeAllConnections();
        });
    }, 60_000);

    const load = async (path: string) => {
        const context = await state.browser?.newContext();

        if (context === undefined) {
            throw new Error("no browser");
        }

        const page = await context.newPage();

        await page.goto(`${state.origin}${path}`);

        return { context, page };
    };

    it("finds a missing alt text, low contrast and a missing language", async () => {
        const { context, page } = await load("/broken");
        const result = await scanPage(page, "start");

        await context.close();

        expect(result.state).toBe("scanned");
        expect(result.url).toBe(`${state.origin}/broken`);

        const violations = result.baseline.violations.map((entry) => entry.id);

        expect(violations).toStrictEqual(expect.arrayContaining(["color-contrast", "html-has-lang", "image-alt"]));

        const image = result.baseline.violations.find((entry) => entry.id === "image-alt");

        expect(image?.nodeCount).toBe(1);
        expect(image?.nodes[0]?.selector).toBe("img");
        expect(image?.nodes[0]?.snippet.startsWith("<img")).toBe(true);
        expect(result.baseline.passes).toBeGreaterThan(0);
        expect(result.baseline.inapplicable).toBeGreaterThan(0);
    }, 120_000);

    it("reports nothing for a page without those faults", async () => {
        const { context, page } = await load("/fine");
        const result = await scanPage(page, "start");

        await context.close();

        expect(result.baseline.violations).toStrictEqual([]);
        expect(result.wcag22.violations).toStrictEqual([]);
        expect(result.bestPractice).toBeUndefined();
    }, 120_000);

    it("still runs under a policy that forbids every script, which the page's own inline script obeys", async () => {
        const { context, page } = await load("/csp");

        await expect(page.evaluate(() => "inlineRan" in globalThis)).resolves.toBe(false);

        const result = await scanPage(page, "start");

        await context.close();

        expect(result.state).toBe("scanned");
        expect(result.baseline.violations.map((entry) => entry.id)).toContain("image-alt");
    }, 120_000);

    it("keeps at most ten elements per rule and cuts every selector and snippet to 200 characters", async () => {
        const { context, page } = await load("/many");
        const result = await scanPage(page, "start");

        await context.close();

        const image = result.baseline.violations.find((entry) => entry.id === "image-alt");

        expect(image?.nodeCount).toBe(12);
        expect(image?.nodes).toHaveLength(10);
        expect(image?.nodes.every((node) => node.selector.length <= 200 && node.snippet.length <= 200 && node.snippet.length > 0)).toBe(true);
    }, 120_000);

    it("reports a run that runs out of time as a timeout", async () => {
        const { context, page } = await load("/fine");
        const result = await scanPage(page, "start", { timeoutMs: 1 });

        await context.close();

        expect(result).toMatchObject({ reason: "timeout", state: "not-scanned" });
    }, 120_000);

    it("ran exactly the rules the metadata predicts for each pass", async () => {
        const { context, page } = await load("/fine");
        const result = await scanPage(page, "start", { bestPractice: true });

        await context.close();

        const rules = ruleMetadata();
        const predicted = (tags: ReadonlyArray<string>): string[] =>
            sorted(
                rules
                    .filter((rule) => !rule.tags.includes("deprecated") && !rule.tags.includes("experimental") && rule.tags.some((tag) => tags.includes(tag)))
                    .map((rule) => rule.id),
            );

        expect(sorted(result.baseline.ruleIds)).toStrictEqual(predicted(BASELINE_TAGS));
        expect(sorted(result.wcag22.ruleIds)).toStrictEqual(predicted(WCAG22_TAGS));
        expect(result.wcag22.ruleIds).toContain("target-size");
        expect(sorted(result.bestPractice?.ruleIds ?? [])).toStrictEqual(predicted(["best-practice"]));
    }, 120_000);

    it("reports a page that went away as not scanned, never as clean", async () => {
        const { context, page } = await load("/fine");
        await context.close();

        const result = await scanPage(page, "start");

        expect(result.state).toBe("not-scanned");
        expect(result.reason).toBe("error");
        expect(result.baseline.violations).toStrictEqual([]);
    }, 120_000);

    it("uses the axe version and rule list that the coverage is computed from", () => {
        expect(AXE_VERSION).toMatch(VERSION);
        expect(computeCoverage(ruleMetadata()).total).toBe(55);
        expect(ruleMetadata().some((rule) => criteriaOfRule(rule).length > 0)).toBe(true);
    });
});
