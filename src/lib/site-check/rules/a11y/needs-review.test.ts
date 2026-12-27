import { describe, expect, it } from "vitest";

import { plainValues } from "@/lib/site-check/a11y/plain";
import { pass, result, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import a11yNeedsReview from "@/lib/site-check/rules/a11y/needs-review";
import a11yNeedsReviewWcag22 from "@/lib/site-check/rules/a11y/needs-review-wcag22";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

const VALUES = {
    axeRule: "color-contrast",
    criteria: "1.4.3",
    nodes: 1,
    pages: 1,
    selector: "p",
    snippet: "<p>",
    url: "https://example.test/",
    ...plainValues("color-contrast"),
};

describe("a11y-needs-review", () => {
    it("reports incomplete results as a heuristic, never as a measured failure", () => {
        const findings = runRules(
            [a11yNeedsReview],
            scan([scanned("/", "start", { baseline: pass({ incomplete: [result("color-contrast", "serious", 2, "p.over-image")] }) })]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "heuristic",
            needsLegalReview: false,
            ruleId: "a11y-needs-review",
            severity: "low",
            state: "found",
            values: { axeRule: "color-contrast", criteria: "1.4.3", nodes: 2, pages: 1 },
        });
    });

    it("leaves out violations, best-practice results and the second pass", () => {
        expect(
            runRules(
                [a11yNeedsReview],
                scan([
                    scanned("/", "start", {
                        baseline: pass({ incomplete: [result("heading-order", "moderate")], violations: [result("image-alt", "critical")] }),
                        wcag22: pass({ incomplete: [result("target-size", "serious")] }),
                    }),
                ]),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yNeedsReview, [VALUES])).toStrictEqual([]);
    });
});

describe("a11y-needs-review-wcag22", () => {
    it("reports the incomplete results of the second pass on their own", () => {
        const findings = runRules(
            [a11yNeedsReviewWcag22],
            scan([scanned("/", "start", { wcag22: pass({ incomplete: [result("target-size", "serious", 4, "a.icon")] }) })]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "heuristic",
            ruleId: "a11y-needs-review-wcag22",
            state: "found",
            values: { axeRule: "target-size", criteria: "2.5.8", nodes: 4 },
        });
        expect(
            runRules([a11yNeedsReviewWcag22], scan([scanned("/", "start", { baseline: pass({ incomplete: [result("color-contrast", "serious")] }) })])),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yNeedsReviewWcag22, [{ ...VALUES, axeRule: "target-size", criteria: "2.5.8" }])).toStrictEqual([]);
    });
});
