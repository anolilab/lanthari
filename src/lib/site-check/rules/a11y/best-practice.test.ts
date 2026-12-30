import { describe, expect, it } from "vitest";

import a11yBestPractice from "@/lib/site-check/rules/a11y/best-practice";
import { pass, result, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("a11y-best-practice", () => {
    it("reports the best-practice pass and rules without a criterion as a heuristic with the lowest severity", () => {
        const findings = runRules(
            [a11yBestPractice],
            scan([
                scanned("/", "start", {
                    baseline: pass({ violations: [result("made-up-rule", "critical", 1, "div.x")] }),
                    bestPractice: pass({ incomplete: [], violations: [result("heading-order", "moderate", 2, "h4.title")] }),
                }),
            ]),
        );

        expect(findings.map((finding) => finding.values.axeRule)).toStrictEqual(["made-up-rule", "heading-order"]);
        expect(findings[0]).toMatchObject({ kind: "heuristic", ruleId: "a11y-best-practice", severity: "low", state: "found" });
    });

    it("stays silent when no best-practice pass ran and every rule is tied to a criterion", () => {
        expect(
            runRules([a11yBestPractice], scan([scanned("/", "start", { baseline: pass({ violations: [result("image-alt", "critical")] }) })])),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(a11yBestPractice, [
                { axeRule: "heading-order", nodes: 1, pages: 1, selector: "h4", snippet: "<h4>", url: "https://example.test/" },
            ]),
        ).toStrictEqual([]);
    });
});
