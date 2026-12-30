import { describe, expect, it } from "vitest";

import { planBefore } from "../../lunora/lib/enforce";

/** The plan the sites were held to until now: one rule for every caller that records "from". */

const NOW = 1_000_000;

describe("planBefore", () => {
    it("is free when the organisation has no settings yet", () => {
        expect(planBefore(null, NOW)).toBe("free");
    });

    it("is the plan the sites were last held to, whatever the row derives now", () => {
        expect(planBefore({ enforcedPlan: "agency", plan: "free", trialEndsAt: undefined }, NOW)).toBe("agency");
    });

    it("falls back to the plan the row derives, trial included, for a row from before the marker", () => {
        expect(planBefore({ enforcedPlan: undefined, plan: "free", trialEndsAt: NOW + 1 }, NOW)).toBe("pro");
        expect(planBefore({ enforcedPlan: undefined, plan: "free", trialEndsAt: NOW - 1 }, NOW)).toBe("free");
        expect(planBefore({ enforcedPlan: undefined, plan: "agency", trialEndsAt: NOW + 1 }, NOW)).toBe("agency");
    });
});
