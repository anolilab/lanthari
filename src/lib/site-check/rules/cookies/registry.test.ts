import { describe, expect, it } from "vitest";

import cookieRules from "@/lib/site-check/rules/cookies/registry";
import steps from "@/lib/site-check/steps";

describe("cookie rule registry", () => {
    it("has unique rule ids", () => {
        const ids = cookieRules.map((rule) => rule.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toHaveLength(4);
    });

    it("only uses step keys that exist, and the step has text in both languages", () => {
        const keys = new Set(steps.map((step) => step.key));

        for (const rule of cookieRules) {
            expect(keys.has(rule.stepKey), `${rule.id} uses the unknown step ${rule.stepKey}`).toBe(true);
        }

        const step = steps.find((candidate) => candidate.key === "technical-cookie-flags");

        expect(step?.title.de).toBe("Cookie-Eigenschaften prüfen");
        expect(step?.title.en.trim()).not.toBe("");
    });
});
