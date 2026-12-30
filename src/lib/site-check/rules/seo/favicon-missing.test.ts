import { describe, expect, it } from "vitest";

import type { PageResponse } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import faviconMissing from "@/lib/site-check/rules/seo/favicon-missing";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

const ICON = `${ORIGIN}/favicon.ico`;

const iconPage = (status: number, contentType: string): PageResponse =>
    page("", { finalUrl: ICON, headers: { "content-type": contentType }, role: "favicon", status, url: ICON });

const states = (pages: PageResponse[], overrides = {}): string[] => runRules([faviconMissing], scan(pages, overrides)).map((finding) => finding.state);

describe("seo-favicon-missing", () => {
    it("reports a start page with no icon link when /favicon.ico is gone or is a page", () => {
        for (const answer of [iconPage(404, "text/html"), iconPage(410, "text/html"), iconPage(200, "text/html; charset=utf-8")]) {
            const findings = runRules([faviconMissing], scan([pageAt("/", goodHtml()), answer]));

            expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: ICON }]);
            expect(findings[0]).toMatchObject({ group: "seo", kind: "measured", ruleId: "seo-favicon-missing", severity: "low", state: "found" });
        }
    });

    it("stays silent when the start page names an icon, whatever the address is, and does not need the request", () => {
        for (const href of ["/favicon.svg", "data:image/png;base64,AAAA", "https://cdn.example.net/i.png"]) {
            expect(states([pageAt("/", goodHtml(`<link rel="shortcut icon" href="${href}">`))])).toStrictEqual([]);
        }
    });

    it("stays silent when /favicon.ico serves an image", () => {
        expect(states([pageAt("/", goodHtml()), iconPage(200, "image/x-icon")])).toStrictEqual([]);
    });

    it("does not count an empty icon link as an icon", () => {
        expect(states([pageAt("/", goodHtml('<link rel="icon" href=" ">')), iconPage(404, "text/html")])).toStrictEqual(["found"]);
    });

    it("says nothing when the request was not made", () => {
        expect(states([pageAt("/", goodHtml())])).toStrictEqual([]);
    });

    it("does not test a refusal, a limit or a server error, and a request that failed", () => {
        for (const status of [401, 403, 429, 500, 503]) {
            expect(states([pageAt("/", goodHtml()), iconPage(status, "text/html")])).toStrictEqual(["not-tested"]);
        }

        expect(states([pageAt("/", goodHtml())], { incomplete: [{ reason: "timeout", role: "favicon", url: ICON }] })).toStrictEqual(["not-tested"]);
    });

    it("says why a start page that was not read was not: the rate limit, a bot challenge, a loop of redirects", () => {
        for (const reason of ["rate-limited", "challenge-page", "redirects"] as const) {
            const results = runRules([faviconMissing], scan([], { incomplete: [{ reason, role: "start", url: `${ORIGIN}/` }] }));

            expect(
                results.map((finding) => [finding.state, finding.values.reason]),
                reason,
            ).toStrictEqual([["not-tested", reason]]);
        }
    });

    it("does not test a start page that could not be read, or was cut before the head ended", () => {
        expect(states([pageAt("/", "", { status: 503 })])).toStrictEqual(["not-tested"]);
        expect(states([pageAt("/", "<html><head>", { truncated: true }), iconPage(404, "text/html")])).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(faviconMissing, [{ url: ICON }])).toStrictEqual([]);
    });
});
