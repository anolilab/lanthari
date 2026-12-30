import { describe, expect, it } from "vitest";

import type { PageResponse } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import notFoundStatus from "@/lib/site-check/rules/seo/not-found-status";
import { runRules } from "@/lib/site-check/rules/run-rules";

const MISSING = `${ORIGIN}/pruefung-seite-nicht-vorhanden`;

const probePage = (status: number, overrides: Partial<PageResponse> = {}): PageResponse =>
    page("<p>x</p>", { finalUrl: MISSING, role: "not-found", status, url: MISSING, ...overrides });

const states = (pages: PageResponse[], overrides = {}): string[] => runRules([notFoundStatus], scan(pages, overrides)).map((finding) => finding.state);

describe("seo-not-found-status", () => {
    it("reports a missing address that answers with a success, also after a redirect to the start page", () => {
        for (const answer of [probePage(200), probePage(200, { finalUrl: `${ORIGIN}/` })]) {
            const findings = runRules([notFoundStatus], scan([pageAt("/", goodHtml()), answer]));

            expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: MISSING }]);
            expect(findings[0]).toMatchObject({ group: "seo", kind: "measured", ruleId: "seo-not-found-status", severity: "low", state: "found" });
        }
    });

    it("stays silent for 404 and 410", () => {
        for (const status of [404, 410]) {
            expect(states([pageAt("/", goodHtml()), probePage(status)])).toStrictEqual([]);
        }
    });

    it("does not test a refusal, a limit or a server error, and a request that failed", () => {
        for (const status of [401, 403, 429, 500, 503]) {
            expect(states([pageAt("/", goodHtml()), probePage(status)])).toStrictEqual(["not-tested"]);
        }

        expect(states([pageAt("/", goodHtml())], { incomplete: [{ reason: "redirects", role: "not-found", url: MISSING }] })).toStrictEqual(["not-tested"]);
    });

    it("says nothing when the request was not made", () => {
        expect(states([pageAt("/", goodHtml())])).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(notFoundStatus, [{ url: MISSING }])).toStrictEqual([]);
    });
});
