import { describe, expect, it } from "vitest";

import { RULES_AS_OF, RULES_VERSION } from "@/lib/site-check/version";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

describe("rule-set version", () => {
    it("is a positive whole number with a valid date", () => {
        expect(Number.isSafeInteger(RULES_VERSION)).toBe(true);
        expect(RULES_VERSION).toBeGreaterThanOrEqual(1);
        expect(RULES_AS_OF).toMatch(ISO_DATE);
        expect(Number.isNaN(new Date(`${RULES_AS_OF}T00:00:00Z`).getTime())).toBe(false);
    });
});
