import { describe, expect, it } from "vitest";

import { plainValues } from "@/lib/site-check/a11y/plain";
import { pass, result, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import a11yViolationWcag22 from "@/lib/site-check/rules/a11y/violation-wcag22";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("a11y-violation-wcag22", () => {
    it("reports the second pass on its own and never above medium", () => {
        const findings = runRules(
            [a11yViolationWcag22],
            scan([scanned("/", "start", { wcag22: pass({ violations: [result("target-size", "critical", 5, "a.small")] }) })]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "measured",
            ruleId: "a11y-violation-wcag22",
            severity: "medium",
            state: "found",
            values: { axeRule: "target-size", criteria: "2.5.8", nodes: 5, pages: 1 },
        });
    });

    it("stays silent for the first pass and for a clean second pass", () => {
        expect(
            runRules([a11yViolationWcag22], scan([scanned("/", "start", { baseline: pass({ violations: [result("image-alt", "critical")] }) })])),
        ).toStrictEqual([]);
        expect(runRules([a11yViolationWcag22], scan([scanned("/")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(a11yViolationWcag22, [
                {
                    axeRule: "target-size",
                    criteria: "2.5.8",
                    nodes: 1,
                    pages: 1,
                    selector: "a",
                    snippet: "<a>",
                    url: "https://example.test/",
                    ...plainValues("target-size"),
                },
            ]),
        ).toStrictEqual([]);
    });
});
