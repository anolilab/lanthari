import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { AREA_DECISIONS, ruleRunsIn } from "@/lib/site-check/rules/area-decisions";
import { computeCounts, REGISTRIES } from "@/lib/site-check/rules/counts";
import type { RuleDefinition } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * An area-only rule (`onlyIn`) runs for a site of its country when that country's flag is on, and is skipped without a trace in every
 * other case: no finding, no "not applicable" row, no count. A fake rule stands for the Austrian and Swiss rules the later steps add.
 */

const ALL_RULES = REGISTRIES.flat() as unknown as ReadonlyArray<RuleDefinition<never>>;

/** An area-only rule that reports one finding; it throws when it is evaluated where it must not be. */
const areaOnly = (
    onlyIn: RuleDefinition<undefined>["onlyIn"],
    evaluate: RuleDefinition<undefined>["evaluate"] = () => [{ state: "found", values: {} }],
): RuleDefinition<undefined> => {
    return {
        basis: [{ kind: "statute", reference: "ECG § 5 Abs. 1" }],
        evaluate,
        group: "legal-pages",
        id: "fake-area-only",
        kind: "heuristic",
        messages: { de: { observation: "o", recommendation: "r", title: "t" }, en: { observation: "o", recommendation: "r", title: "t" } },
        needsLegalReview: true,
        onlyIn,
        severity: "medium",
        stepKey: "fake",
    };
};

const neverEvaluated = (): never => {
    throw new Error("the area-only rule was evaluated");
};

describe("an area-only rule", () => {
    it("runs for a site of its country when the country's flag is on", () => {
        expect(runRules([areaOnly(["at"])], undefined, areaContext({ area: "at", areaRules: ["at"] }))).toHaveLength(1);
        expect(runRules([areaOnly(["at", "ch"])], undefined, areaContext({ area: "ch", areaRules: ["ch"] }))).toHaveLength(1);
        expect(runRules([areaOnly(["at"])], undefined, areaContext({ area: "at", areaRules: ["at", "ch"] }))).toHaveLength(1);
    });

    it.each([
        ["with no flag on", "at", undefined],
        ["with an empty list", "at", []],
        ["with the flag of the other country", "at", ["ch"]],
        ["on a German site", "de", ["at", "ch"]],
        ["on a Swiss site when the rule is Austrian", "ch", ["at", "ch"]],
        ["on a site without an area", undefined, ["at"]],
    ] as const)("is skipped without a trace %s: no finding and no row for it", (_name, area, areaRules) => {
        expect(runRules([areaOnly(["at"], neverEvaluated)], undefined, areaContext({ area, areaRules }))).toEqual([]);
    });

    it("never produces a 'law elsewhere' row, where a rule that does not apply in the area does", () => {
        const elsewhere: RuleDefinition<undefined> = { ...areaOnly(undefined), appliesIn: ["de"], id: "fake-german" };

        for (const area of ["at", "ch", "de"] as const) {
            for (const areaRules of [undefined, [], ["at"], ["ch"], ["at", "ch"]] as const) {
                const results = runRules([areaOnly(["at"], () => []), elsewhere], undefined, areaContext({ area, areaRules }));

                // The rule that ran finds nothing, so any row of it would be a "not applicable" one.
                expect(results.map((result) => [result.ruleId, result.state])).toEqual([["fake-german", area === "de" ? "found" : "not-applicable"]]);
            }
        }
    });

    it("is decided by one predicate, which the shop's page loading uses too", () => {
        expect(ruleRunsIn(areaOnly(["at"]), areaContext({ area: "at", areaRules: ["at"] }))).toBe(true);
        expect(ruleRunsIn(areaOnly(["at"]), areaContext({ area: "at" }))).toBe(false);
        expect(ruleRunsIn(areaOnly(["at"]), areaContext({ area: "de", areaRules: ["at"] }))).toBe(false);
        // A rule that is not area-only is decided by `appliesIn` and the table, the flags make no difference.
        expect(ruleRunsIn({ id: "a-rule-without-a-decision" }, areaContext({ area: "ch" }))).toBe(true);
        expect(ruleRunsIn({ appliesIn: ["de"], id: "x" }, areaContext({ area: "at", areaRules: ["at"] }))).toBe(false);
    });

    it("needs no entry in the area decisions, and no registered rule is both area-only and decided by appliesIn", () => {
        expect(AREA_DECISIONS["fake-area-only"]).toBeUndefined();

        for (const rule of ALL_RULES) {
            expect(rule.onlyIn !== undefined && (rule.appliesIn !== undefined || AREA_DECISIONS[rule.id] !== undefined), rule.id).toBe(false);
        }
    });

    it("is not counted in the public rule counts, even though it can report a finding, so the page keeps its number", () => {
        const before = computeCounts();
        const after = computeCounts([...REGISTRIES, [areaOnly(["at"])]]);

        expect(after).toEqual(before);
        expect(before.total).toBe(213);
    });
});
