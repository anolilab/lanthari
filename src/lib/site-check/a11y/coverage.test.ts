import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { computeCoverage, criteriaLine, criteriaOfRule, criterionOfTag } from "@/lib/site-check/a11y/coverage";
import { ruleMetadata } from "@/lib/site-check/a11y/run.server";
import { WCAG21_CRITERIA, WCAG22_CRITERIA } from "@/lib/site-check/a11y/wcag-criteria";

/**
 * The list of criteria without an automated rule is derived here from the rule metadata of the installed axe-core. The
 * research note counted 21 of the 55 criteria (20 of 50 for WCAG 2.1) at axe-core 4.14.1; those numbers and the 34
 * criteria it listed are only a cross-check. When axe-core is upgraded, this test shows what changed.
 */

const NOTE_WITHOUT_RULE = [
    "1.2.1",
    "1.2.3",
    "1.2.4",
    "1.2.5",
    "1.3.2",
    "1.3.3",
    "1.3.4",
    "1.4.5",
    "1.4.11",
    "1.4.13",
    "2.1.2",
    "2.1.4",
    "2.3.1",
    "2.4.5",
    "2.4.6",
    "2.4.11",
    "2.5.1",
    "2.5.2",
    "2.5.4",
    "2.5.7",
    "3.2.1",
    "3.2.2",
    "3.2.3",
    "3.2.4",
    "3.2.6",
    "3.3.1",
    "3.3.3",
    "3.3.4",
    "3.3.7",
    "3.3.8",
    "4.1.3",
];

describe("the WCAG criteria data", () => {
    it("has the 55 criteria of WCAG 2.2 at level A and AA, six of them new in 2.2, and 50 for WCAG 2.1", () => {
        expect(WCAG22_CRITERIA).toHaveLength(55);
        expect(new Set(WCAG22_CRITERIA.map((entry) => entry.id)).size).toBe(55);
        expect(WCAG22_CRITERIA.filter((entry) => entry.isNewIn22).map((entry) => entry.id)).toStrictEqual([
            "2.4.11",
            "2.5.7",
            "2.5.8",
            "3.2.6",
            "3.3.7",
            "3.3.8",
        ]);
        expect(WCAG21_CRITERIA).toHaveLength(50);
        expect(WCAG21_CRITERIA.map((entry) => entry.id)).toContain("4.1.1");
        expect(WCAG22_CRITERIA.map((entry) => entry.id)).not.toContain("4.1.1");
    });
});

describe("criterionOfTag", () => {
    it("reads a tag as principle, guideline and criterion", () => {
        expect(criterionOfTag("wcag111")).toBe("1.1.1");
        expect(criterionOfTag("wcag1412")).toBe("1.4.12");
        expect(criterionOfTag("wcag258")).toBe("2.5.8");
        expect(criterionOfTag("wcag2a")).toBeUndefined();
        expect(criterionOfTag("wcag22aa")).toBeUndefined();
        expect(criterionOfTag("best-practice")).toBeUndefined();
    });
});

describe("coverage from the installed axe-core", () => {
    const coverage = computeCoverage(ruleMetadata());

    it("matches the research cross-check, with the three criteria the probes add: 24 of 55 criteria and 23 of 50", () => {
        expect(axe.version).toBe("4.14.1");
        expect(coverage.total).toBe(55);
        expect(coverage.automated).toBe(24);
        expect(coverage.baselineTotal).toBe(50);
        expect(coverage.baselineAutomated).toBe(23);
        expect(coverage.notAutomated).toHaveLength(31);
    });

    it("lists the criteria without an automated rule or probe: the research note less the three the probes cover", () => {
        expect(coverage.notAutomated.map((entry) => entry.id)).toStrictEqual(NOTE_WITHOUT_RULE);
        expect(criteriaLine(coverage.notAutomated).startsWith("1.2.1 Audio-only and Video-only (Prerecorded), 1.2.3 ")).toBe(true);
    });

    it("counts 2.5.8 from the second pass and leaves out retired and experimental rules", () => {
        const rules = ruleMetadata();
        const byId = (id: string) => rules.find((rule) => rule.id === id);

        expect(criteriaOfRule(byId("target-size") ?? { id: "", tags: [] })).toStrictEqual(["2.5.8"]);
        expect(criteriaOfRule(byId("audio-caption") ?? { id: "", tags: [] })).toStrictEqual([]);
        expect(criteriaOfRule(byId("css-orientation-lock") ?? { id: "", tags: [] })).toStrictEqual([]);
        expect(criteriaOfRule(byId("heading-order") ?? { id: "", tags: [] })).toStrictEqual([]);
    });
});
