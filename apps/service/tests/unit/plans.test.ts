import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { a11yRotationOf, cadenceAllowed, entitlementsFromPlans, PLANS, planById } from "../../lunora/plans";

describe("plan catalog", () => {
    it("has free, pro and agency with growing limits", () => {
        expect(PLANS.map((plan) => plan.id)).toEqual(["free", "pro", "agency"]);

        const [free, pro, agency] = PLANS.map((plan) => plan.limits);

        expect(free!.sites).toBeLessThan(pro!.sites);
        expect(pro!.sites).toBeLessThan(agency!.sites);
        expect(free!.alerts).toBe(false);
        expect(pro!.alerts).toBe(true);
    });

    it("gives the API to Pro and Agency, not to Free", () => {
        expect(PLANS.map((plan) => [plan.id, plan.limits.api])).toEqual([
            ["free", false],
            ["pro", true],
            ["agency", true],
        ]);
    });

    it("holds 10, 100 and 500 accessibility pages in the rotation, and reads 0, 30 and 90 of them beyond the sample in one check", () => {
        expect(PLANS.map((plan) => [plan.id, plan.limits.a11yPages, plan.limits.a11yPagesPerRun])).toEqual([
            ["free", 10, 0],
            ["pro", 100, 30],
            ["agency", 500, 90],
        ]);
        expect(PLANS.map((plan) => a11yRotationOf(plan.limits))).toEqual([
            { perRun: 0, size: 0 },
            { perRun: 30, size: 90 },
            { perRun: 90, size: 490 },
        ]);
    });

    it("reads two batches of the engine in a check at most, and never more pages than the rotation holds", () => {
        expect(PLANS.every((plan) => plan.limits.a11yPagesPerRun <= 90)).toBe(true);
        expect(a11yRotationOf({ ...planById("agency").limits, a11yPages: 20, a11yPagesPerRun: 90 })).toEqual({ perRun: 10, size: 10 });
        expect(a11yRotationOf({ ...planById("pro").limits, a11yPages: 5 })).toEqual({ perRun: 0, size: 0 });
    });

    it("names the accessibility pages of a plan as pages in rotation (or, for a plan with no rotation, as pages up to that number), and never prints the number a check reads", () => {
        for (const file of ["src/components/landing/pricing.tsx", "src/routes/_app.settings.billing.tsx"]) {
            const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

            expect(source).toContain("Barrierefreiheit: bis zu {");
            expect(source).toContain("Seiten im Wechsel");
            // The plan with no extra pages per run is worded without "im Wechsel"; the number of pages one check reads is never shown.
            expect(source).not.toMatch(/\{[\w.]*a11yPagesPerRun\}|Seiten geprüft/);
        }
    });

    it("treats an unknown plan as free, never as unlimited", () => {
        expect(planById("legacy-unlimited").id).toBe("free");
        expect(planById(undefined).id).toBe("free");
    });

    it("allows a cadence only up to the plan's fastest", () => {
        const free = planById("free").limits;
        const pro = planById("pro").limits;

        expect(cadenceAllowed(free, "monthly")).toBe(true);
        expect(cadenceAllowed(free, "weekly")).toBe(false);
        expect(cadenceAllowed(pro, "weekly")).toBe(true);
        expect(cadenceAllowed(pro, "daily")).toBe(false);
        expect(cadenceAllowed(planById("agency").limits, "daily")).toBe(true);
    });

    it("derives entitlements for priced plans only, with the monthly check allowance", () => {
        const { plans } = entitlementsFromPlans(PLANS);

        expect(Object.keys(plans)).toEqual(["pro", "agency"]);
        expect(plans["pro"]!.limits).toMatchObject({ checks: 30, seats: 5 });
    });
});
