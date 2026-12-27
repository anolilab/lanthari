import { describe, expect, it } from "vitest";

import { plainValues } from "@/lib/site-check/a11y/plain";
import { pass, result, scan, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";
import a11yViolation from "@/lib/site-check/rules/a11y/violation";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("a11y-violation", () => {
    it("merges one axe rule across pages and orders the findings by impact", () => {
        const findings = runRules(
            [a11yViolation],
            scan([
                scanned("/", "start", {
                    baseline: pass({ violations: [result("color-contrast", "serious", 2, "p.pale"), result("image-alt", "critical", 1, "img.logo")] }),
                }),
                scanned("/kontakt", "contact", { baseline: pass({ violations: [result("image-alt", "moderate", 3, "img.photo")] }) }),
            ]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            {
                axeRule: "image-alt",
                criteria: "1.1.1",
                nodes: 4,
                pages: 2,
                selector: "img.logo",
                snippet: '<img class="x">',
                url: "https://example.test/",
                ...plainValues("image-alt"),
            },
            {
                axeRule: "color-contrast",
                criteria: "1.4.3",
                nodes: 2,
                pages: 1,
                selector: "p.pale",
                snippet: '<p class="x">',
                url: "https://example.test/",
                ...plainValues("color-contrast"),
            },
        ]);
        expect(findings.map((finding) => finding.severity)).toStrictEqual(["high", "high"]);
        expect(findings[0]).toMatchObject({
            group: "accessibility",
            kind: "measured",
            needsLegalReview: true,
            ruleId: "a11y-violation",
            state: "found",
            stepKey: "a11y-fix-violations",
        });
    });

    it("takes the severity from the impact", () => {
        const findings = runRules(
            [a11yViolation],
            scan([
                scanned("/", "start", {
                    baseline: pass({ violations: [result("html-has-lang", "moderate"), result("image-alt", "minor"), result("color-contrast", undefined)] }),
                }),
            ]),
        );

        expect(Object.fromEntries(findings.map((finding) => [finding.values.axeRule, finding.severity]))).toStrictEqual({
            "color-contrast": "medium",
            "html-has-lang": "medium",
            "image-alt": "low",
        });
    });

    it("stays silent without violations, for the second pass, for best-practice and unknown rules, and for pages that were not scanned", () => {
        expect(runRules([a11yViolation], scan([scanned("/")]))).toStrictEqual([]);
        expect(runRules([a11yViolation], scan([scanned("/", "start", { wcag22: pass({ violations: [result("target-size", "serious")] }) })]))).toStrictEqual(
            [],
        );
        expect(
            runRules(
                [a11yViolation],
                scan([scanned("/", "start", { baseline: pass({ violations: [result("heading-order", "moderate"), result("made-up-rule", "critical")] }) })]),
            ),
        ).toStrictEqual([]);
        expect(runRules([a11yViolation], scan([skipped("/")]))).toStrictEqual([]);
    });

    it("never calls a retired or experimental rule or a level AAA tag a measured criterion", () => {
        const findings = runRules(
            [a11yViolation],
            scan([scanned("/", "start", { baseline: pass({ violations: [result("audio-caption", "critical"), result("css-orientation-lock", "serious")] }) })]),
        );

        expect(findings).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(a11yViolation, [
                {
                    axeRule: "image-alt",
                    criteria: "1.1.1",
                    nodes: 1,
                    pages: 1,
                    selector: "img",
                    snippet: "<img>",
                    url: "https://example.test/",
                    ...plainValues("image-alt"),
                },
            ]),
        ).toStrictEqual([]);
    });
});
