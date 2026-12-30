import { describe, expect, it } from "vitest";

import { siteCheckRules } from "@/lib/site-check/run.server";

/**
 * Every rule that can report a finding has a fix recipe (`RuleDefinition.fix`), so a report and an agent's work order say
 * how to fix each finding, not only what was found. An `ok` rule has none. A new rule without a recipe fails here, an area-only
 * rule (`onlyIn`) included: it is a rule of the registries like any other and its findings need the same recipe.
 */
describe("fix recipes", () => {
    it("every rule that can report a finding has one", () => {
        expect(siteCheckRules.filter((rule) => rule.severity !== "ok" && rule.fix === undefined).map((rule) => rule.id)).toStrictEqual([]);
    });

    it("no ok rule has one", () => {
        expect(siteCheckRules.filter((rule) => rule.severity === "ok" && rule.fix !== undefined).map((rule) => rule.id)).toStrictEqual([]);
    });

    it("a rule that needs legal review says a person decides", () => {
        expect(
            siteCheckRules.filter((rule) => rule.needsLegalReview && rule.fix !== undefined && rule.fix.requiresHumanReview !== true).map((rule) => rule.id),
        ).toStrictEqual([]);
    });
});
