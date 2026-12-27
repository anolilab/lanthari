import { describe, expect, it } from "vitest";

import { placeholdersOf } from "@/lib/site-check/message";
import { buildReport } from "@/lib/site-check/report/model";
import { notRunReason } from "@/lib/site-check/report/not-run";
import { AREA_NAMES, areaContext, LEGAL_AREAS } from "@/lib/site-check/legal-area";
import type { LegalArea } from "@/lib/site-check/legal-area";
import { AREA_DECISIONS, AREA_GROUPS, ruleAppliesIn } from "@/lib/site-check/rules/area-decisions";
import { REGISTRIES } from "@/lib/site-check/rules/counts";
import type { RuleDefinition } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { LOCALES } from "@/lib/site-check/types";

type AnyRule = RuleDefinition<never>;

const RULES = REGISTRIES.flat() as unknown as ReadonlyArray<AnyRule>;
/** The rules the table decides: an area-only rule (`onlyIn`) is skipped, not reported, and has its own tests (`area-only.test.ts`). */
const DECIDED = RULES.filter((rule) => rule.onlyIn === undefined);
const IDS = RULES.map((rule) => rule.id);

/** A rule that must not be evaluated: it throws when it is. */
const unevaluated = (rule: AnyRule): RuleDefinition<undefined> => {
    return {
        ...rule,
        evaluate: () => {
            throw new Error(`${rule.id} was evaluated`);
        },
    } as unknown as RuleDefinition<undefined>;
};

/** A rule that finds one thing when it is evaluated. */
const finding = (rule: AnyRule): RuleDefinition<undefined> => {
    return { ...rule, evaluate: () => [{ state: "found", values: { observed: 1 } }] } as unknown as RuleDefinition<undefined>;
};

/** A rule that finds nothing when it is evaluated. */
const silent = (rule: AnyRule): RuleDefinition<undefined> => {
    return { ...rule, evaluate: () => [] } as unknown as RuleDefinition<undefined>;
};

const notApplying = (area: LegalArea): AnyRule[] => RULES.filter((rule) => !ruleAppliesIn(rule, area));

describe("the legal area of each rule", () => {
    it("has a decision for every rule of every registry that is not an area-only one, and none for a rule that does not exist", () => {
        // An area-only rule (`onlyIn`) is decided by its own list and the country flag, not by this table (see the header of area-decisions.ts).
        expect(DECIDED.filter((rule) => AREA_DECISIONS[rule.id] === undefined).map((rule) => rule.id)).toEqual([]);
        expect(Object.keys(AREA_DECISIONS).filter((id) => !IDS.includes(id))).toEqual([]);
    });

    it("names a rule once", () => {
        const named = AREA_GROUPS.flatMap((group) => group.ids);

        expect(named.filter((id, index) => named.indexOf(id) !== index)).toEqual([]);
    });

    it("gives every decision a reason and a reference, and areas that fit its class", () => {
        for (const group of AREA_GROUPS) {
            expect(group.reason.length, group.ids[0]).toBeGreaterThan(40);
            expect(group.reference.length, group.ids[0]).toBeGreaterThan(0);
            expect(group.areas.length).toBeGreaterThan(0);

            if (group.class === "germany-only") {
                expect(group.areas).toEqual(["de"]);
            }

            if (group.class === "everywhere") {
                expect(group.areas).toEqual(LEGAL_AREAS);
            }

            if (group.class === "gdpr-area") {
                expect(group.areas).toEqual(["at", "de"]);
            }

            // Germany is the default and the first launch: no rule is ever left out of it.
            expect(group.areas).toContain("de");
        }
    });

    it("leaves a rule marked for Germany only out of Austria and Switzerland, and runs the rest as today", () => {
        const germanyOnly = RULES.filter((rule) => AREA_DECISIONS[rule.id]?.class === "germany-only");

        expect(germanyOnly.length).toBeGreaterThan(0);

        for (const rule of germanyOnly) {
            expect(ruleAppliesIn(rule, "de"), rule.id).toBe(true);
            expect(ruleAppliesIn(rule, "at"), rule.id).toBe(false);
            expect(ruleAppliesIn(rule, "ch"), rule.id).toBe(false);
        }

        for (const rule of RULES.filter((candidate) => AREA_DECISIONS[candidate.id]?.class === "everywhere")) {
            expect(
                LEGAL_AREAS.every((area) => ruleAppliesIn(rule, area)),
                rule.id,
            ).toBe(true);
        }
    });

    it("runs every rule for Germany, and for a site without an area", () => {
        expect(notApplying("de")).toEqual([]);
    });

    it("lets a rule's own appliesIn win over the table", () => {
        expect(ruleAppliesIn({ appliesIn: ["ch"], id: "consent-storage-before-click" }, "de")).toBe(false);
        expect(ruleAppliesIn({ appliesIn: ["ch"], id: "consent-storage-before-click" }, "ch")).toBe(true);
        expect(ruleAppliesIn({ id: "a-rule-without-a-decision" }, "ch")).toBe(true);
    });

    it("runs the statement page rules for Germany only and the overlay rule for every area", () => {
        const statement = ["a11y-info-page-requirements", "a11y-info-page-barriers", "a11y-info-page-feedback", "a11y-info-page-enforcement"];

        for (const id of statement) {
            expect(ruleAppliesIn({ id }, "de"), id).toBe(true);
            expect(ruleAppliesIn({ id }, "at"), id).toBe(false);
            expect(ruleAppliesIn({ id }, "ch"), id).toBe(false);
        }

        for (const area of ["de", "at", "ch"] as const) {
            expect(ruleAppliesIn({ id: "a11y-overlay-widget" }, area), area).toBe(true);
        }
    });

    it("counts the rules per class", () => {
        const counts = Object.fromEntries(
            ["everywhere", "gdpr-area", "germany-only", "mixed-basis"].map((name) => [
                name,
                RULES.filter((rule) => AREA_DECISIONS[rule.id]?.class === name).length,
            ]),
        );

        expect(counts).toEqual({ everywhere: 132, "gdpr-area": 19, "germany-only": 70, "mixed-basis": 25 });
    });
});

describe("runRules with a legal area", () => {
    it("gives the same results without an area, with none and for Germany", () => {
        const rules = DECIDED.map((rule) => finding(rule));

        expect(runRules(rules, undefined, areaContext({ area: "de" }))).toEqual(runRules(rules, undefined));
        expect(runRules(rules, undefined, areaContext({ area: "de" })).every((result) => result.state === "found")).toBe(true);
    });

    it.each(["at", "ch"] as const)("reports a rule that does not apply for %s as not applicable and does not run it", (area) => {
        const rules = DECIDED.map((rule) => (ruleAppliesIn(rule, area) ? finding(rule) : unevaluated(rule)));
        const results = runRules(rules, undefined, areaContext({ area }));

        expect(results).toHaveLength(DECIDED.length);

        for (const result of results) {
            const applies = ruleAppliesIn(RULES.find((rule) => rule.id === result.ruleId) as AnyRule, area);

            expect(result.state, result.ruleId).toBe(applies ? "found" : "not-applicable");

            if (!applies) {
                const note = (RULES.find((rule) => rule.id === result.ruleId) as AnyRule).elsewhereNote;

                expect(result.values).toEqual({ area, reason: "law-elsewhere", ...(note !== undefined && { note }) });
            }
        }
    });

    it.each(["at", "ch"] as const)("words the reason for %s in German and in English, in the report", (area) => {
        const rules = DECIDED.map((rule) => (ruleAppliesIn(rule, area) ? silent(rule) : unevaluated(rule)));
        const results = runRules(rules, undefined, areaContext({ area }));

        expect(results).toHaveLength(notApplying(area).length);

        for (const locale of LOCALES) {
            const report = buildReport(results, { locale, pagesChecked: 1, rules: RULES, scannedOn: "2026-12-13", site: "example.test" });
            const gated = report.notTested.filter((item) => item.reasonCode === "law-elsewhere");

            expect(gated).toHaveLength(notApplying(area).length);

            for (const item of gated) {
                const text = item.reason.map((segment) => segment.value).join("");

                expect(item.state).toBe("not-applicable");
                expect(text, item.ruleId).toContain(AREA_NAMES[area][locale]);
                const note = (RULES.find((rule) => rule.id === item.ruleId) as AnyRule).elsewhereNote;

                expect(text).toBe(notRunReason("law-elsewhere", locale, { area, ...(note !== undefined && { note }) }));
            }
        }

        // The German text is German, the English one English.
        expect(notRunReason("law-elsewhere", "de", { area })).toContain("Rechtsraum");
        expect(notRunReason("law-elsewhere", "en", { area })).toContain("legal area");
    });

    it("words the reason without an area in general terms", () => {
        expect(notRunReason("law-elsewhere", "de")).toContain("Rechtsraum");
        expect(notRunReason("law-elsewhere", "en")).toContain("legal area");
    });

    it("has no placeholder in the title of a rule that can be left out, so the report can word it", () => {
        for (const rule of RULES.filter((candidate) => LEGAL_AREAS.some((area) => !ruleAppliesIn(candidate, area)))) {
            for (const locale of LOCALES) {
                expect(placeholdersOf(rule.messages[locale].title), `${rule.id} (${locale})`).toEqual([]);
            }
        }
    });
});
