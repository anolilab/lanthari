import { describe, expect, it } from "vitest";

import type { PageResponse } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import h1Count from "@/lib/site-check/rules/seo/h1-count";
import { runRules } from "@/lib/site-check/rules/run-rules";

const page = (body: string, overrides: Partial<PageResponse> = {}): PageResponse => {
    return { body, finalUrl: "https://example.test/", headers: { "content-type": "text/html" }, status: 200, url: "https://example.test/", ...overrides };
};

const scan = (...pages: PageResponse[]) => {
    return { origin: "https://example.test", pages };
};

describe("seo-h1-count", () => {
    it("reports a page without an h1 and a page with four", () => {
        const findings = runRules(
            [h1Count],
            scan(page("<main><p>x</p></main>"), page("<h1>a</h1><h1>b</h1><H1 class=x>c</H1><h1>d</h1>", { finalUrl: "https://example.test/a/" })),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { count: 0, url: "https://example.test/" },
            { count: 4, url: "https://example.test/a/" },
        ]);
        expect(findings[0]).toMatchObject({
            group: "seo",
            kind: "measured",
            ruleId: "seo-h1-count",
            severity: "medium",
            state: "found",
            stepKey: "seo-metadata",
        });
    });

    it("stays silent for exactly one h1, for error pages and for non-HTML", () => {
        expect(
            runRules([h1Count], scan(page("<h1>x</h1>"), page("", { status: 404 }), page("{}", { headers: { "content-type": "application/json" } }))),
        ).toStrictEqual([]);
    });

    it("does not count <h10> or <header>", () => {
        expect(runRules([h1Count], scan(page("<header></header><h10>x</h10><h1>ok</h1>")))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(h1Count, [{ count: 0, url: "https://example.test/" }])).toStrictEqual([]);
    });
});
