import { describe, expect, it } from "vitest";

import { computeCoverage } from "@/lib/site-check/a11y/coverage";
import { ruleMetadata } from "@/lib/site-check/a11y/run.server";
import { WCAG22_CRITERIA } from "@/lib/site-check/a11y/wcag-criteria";

import { MANUAL_CRITERIA } from "../../../../apps/service/lunora/lib/manual-criteria";

/**
 * The guided manual tests (`apps/service/lunora/lib/manual-criteria.ts`) and `computeCoverage` must agree in both directions.
 * Every criterion is either fully automated or has a guide. A guide without a note on what is automated is for a criterion with
 * no automated rule at all; a guide with the note is for a criterion that a rule covers in part. A new axe-core version that adds
 * a rule, or a guide removed from the list, fails here.
 */

const { notAutomated } = computeCoverage(ruleMetadata());
const SLUG = /^[a-z]+(-[a-z]+)*$/;

/**
 * The criteria that an automated rule covers and that have no guide, as they stand with axe-core 4.14.1. Kept by hand on purpose:
 * a criterion whose rules are dropped leaves the automated ones and fails the third test, and one that gains a guide fails it too.
 */
const FULLY_AUTOMATED = ["1.1.1", "1.2.2", "1.3.5", "1.4.2", "1.4.3", "2.4.1", "2.4.2", "2.5.3", "2.5.8", "3.1.1", "3.1.2"];

const without = (ids: ReadonlyArray<string>, other: ReadonlyArray<string>): string[] => ids.filter((id) => !other.includes(id));
const idsOf = (criteria: ReadonlyArray<{ id: string }>): string[] => criteria.map((entry) => entry.id);

describe("manual criteria", () => {
    it("have a guide for every criterion without an automated rule, and none for another without saying what is automated", () => {
        const wanted = idsOf(notAutomated);
        const whole = idsOf(MANUAL_CRITERIA.filter((entry) => entry.automated === undefined));

        expect(without(whole, wanted), "has a guide without a note, but a rule covers it now").toStrictEqual([]);
        expect(without(wanted, whole), "has no guide").toStrictEqual([]);
    });

    it("say what is automated only for a criterion that has an automated rule", () => {
        const withRule = without(idsOf(WCAG22_CRITERIA), idsOf(notAutomated));
        const partial = MANUAL_CRITERIA.filter((entry) => entry.automated !== undefined);

        expect(without(idsOf(partial), withRule), "has a note on what is automated, but no rule covers it").toStrictEqual([]);
        expect(partial).toHaveLength(13);

        for (const entry of partial) {
            expect(entry.automated?.de.length, entry.id).toBeGreaterThan(0);
            expect(entry.automated?.en.length, entry.id).toBeGreaterThan(0);
        }
    });

    it("leave exactly the fully automated criteria without a guide", () => {
        const guided = idsOf(MANUAL_CRITERIA);

        expect(new Set(without(idsOf(WCAG22_CRITERIA), guided))).toStrictEqual(new Set(FULLY_AUTOMATED));
    });

    it("carry the level of the WCAG 2.2 list", () => {
        for (const entry of MANUAL_CRITERIA) {
            expect(WCAG22_CRITERIA.find((criterion) => criterion.id === entry.id)?.level, entry.id).toBe(entry.level);
        }
    });

    it("link the W3C Understanding page of their criterion, one page each", () => {
        for (const entry of MANUAL_CRITERIA) {
            expect(entry.slug, entry.id).toMatch(SLUG);
        }

        expect(new Set(MANUAL_CRITERIA.map((entry) => entry.slug)).size).toBe(MANUAL_CRITERIA.length);
    });
});
