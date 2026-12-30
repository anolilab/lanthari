import { describe, expect, it } from "vitest";

import httpRules from "@/lib/site-check/rules/registry";
import steps from "@/lib/site-check/steps";

describe("rule registry", () => {
    it("has unique rule ids", () => {
        const ids = httpRules.map((rule) => rule.id);

        expect(new Set(ids).size).toBe(ids.length);
    });

    it("only uses step keys that exist", () => {
        const keys = new Set(steps.map((step) => step.key));

        for (const rule of httpRules) {
            expect(keys.has(rule.stepKey), `${rule.id} uses the unknown step ${rule.stepKey}`).toBe(true);
        }
    });

    it("has steps with text in both languages", () => {
        for (const step of steps) {
            for (const locale of ["de", "en"] as const) {
                expect(step.title[locale].trim(), `${step.key} ${locale} title`).not.toBe("");
                expect(step.text[locale].trim(), `${step.key} ${locale} text`).not.toBe("");
            }
        }
    });
});
