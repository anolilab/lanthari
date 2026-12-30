import { describe, expect, it } from "vitest";

import { VARIANTS } from "@/lib/site-check/reference/variants";
import consentRules from "@/lib/site-check/rules/consent/registry";

/**
 * Keeps the reference sites alive without a browser: a new consent rule without a site that exercises it, and an expectation
 * that names a rule that is gone, both fail here.
 */

/** Rules that judge a request to a real Google measurement host, which a page on this machine cannot make. Covered by the synthetic captures. */
const NOT_DRIVEN_FROM_LOOPBACK = [
    "consent-google-consent-after-reject",
    "consent-google-consent-mode-before-choice",
    "consent-google-consent-denied-after-reject",
    "consent-tcf-consent-before-choice",
    "consent-tcf-consent-after-reject",
    "consent-fingerprinting-before-choice",
];

/** The one rule whose only result is "not tested": it names what the capture did not look at. */
const ONLY_NOT_TESTED = "consent-frame-not-loaded";

const ruleIds = consentRules.map((rule) => rule.id);
/** The Austrian rules (`onlyIn`) run only for an Austrian site with its country's rules on, which the reference sites are not: their detection is the German rules', and `rules/austria.test.ts` holds them to it. */
const everyonesRuleIds = consentRules.filter((rule) => rule.onlyIn === undefined).map((rule) => rule.id);
const withResult = new Set(
    VARIANTS.flatMap(({ expect: { results } }) =>
        Object.entries(results)
            .filter(([, states]) => states.some((state) => state !== "not-tested"))
            .map(([id]) => id),
    ),
);

describe("the reference sites", () => {
    it("have unique names and a description", () => {
        expect(new Set(VARIANTS.map(({ name }) => name)).size).toBe(VARIANTS.length);
        expect(VARIANTS.every(({ description }) => description.length > 20)).toBe(true);
    });

    it("name only rules that exist", () => {
        const named = VARIANTS.flatMap(({ expect: { results } }) => Object.keys(results));

        expect(named.filter((id) => !ruleIds.includes(id))).toStrictEqual([]);
    });

    it("exercise every consent rule, or say why one cannot be driven here", () => {
        const missing = everyonesRuleIds.filter((id) => !withResult.has(id) && !NOT_DRIVEN_FROM_LOOPBACK.includes(id) && id !== ONLY_NOT_TESTED);

        expect(missing).toStrictEqual([]);
    });

    it("list a rule as not driven only while no site gives it a result", () => {
        expect(NOT_DRIVEN_FROM_LOOPBACK.filter((id) => withResult.has(id) || !ruleIds.includes(id))).toStrictEqual([]);
    });
});
