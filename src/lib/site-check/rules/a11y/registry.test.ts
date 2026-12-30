import { describe, expect, it } from "vitest";

import { SCOPE_QUESTIONS, STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import a11ySteps from "@/lib/site-check/rules/a11y/steps";

/** Checks over the texts and sources of every accessibility rule, in the same spirit as the checks on the search rules. */

const FIELDS = ["observation", "recommendation", "title"] as const;
const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;
const COLON_HINGE = /: (?!\{)/;
/** What no text may say: a verdict on a site, or on whether the law applies to it. */
const VERDICT_EN =
    /\b(?:BFSG applies|does not apply|is accessible|are accessible|complies|compliant|illegal|violates|unlawful|strictly necessary|passes the BFSG)\b/i;
const VERDICT_DE =
    /\b(?:BFSG gilt|gilt nicht|ist barrierefrei|sind barrierefrei|rechtswidrig|verstößt|unzulässig|unbedingt erforderlich|illegal|erfüllt die Anforderungen)\b/i;
const AXE_SHARE = /57\s?%|57 percent|57 Prozent/;
const STATUTE_URL = /^https:\/\/www\.gesetze-im-internet\.de\//;
const RULE_FILES = import.meta.glob<{ default: { evaluate?: unknown; id?: string } }>(["./*.ts", "!./*.test.ts"], { eager: true });

const MESSAGE_TEXTS = accessibilityRules.flatMap((rule) =>
    FIELDS.map((field) => {
        return { de: rule.messages.de[field], en: rule.messages.en[field], label: `${rule.id} ${field}` };
    }),
);

describe("accessibility rules", () => {
    it("are all registered", () => {
        const registered = new Set(accessibilityRules.map((rule) => rule.id));
        const defined = Object.values(RULE_FILES)
            .map((module) => module.default)
            .filter((value) => typeof value === "object" && typeof value.evaluate === "function")
            .map((value) => value.id);

        expect(defined.length).toBeGreaterThan(10);

        for (const id of defined) {
            expect(registered.has(id ?? ""), `${id ?? "?"} is not in the registry`).toBe(true);
        }

        expect(new Set(accessibilityRules.map((rule) => rule.id)).size).toBe(accessibilityRules.length);
    });

    it("sit in the accessibility group, with an id of their own prefix and a step that exists", () => {
        const stepKeys = new Set(a11ySteps.map((step) => step.key));

        for (const rule of accessibilityRules) {
            expect(rule.group, rule.id).toBe("accessibility");
            expect(rule.id.startsWith("a11y-"), rule.id).toBe(true);
            expect(stepKeys.has(rule.stepKey), `${rule.id} step ${rule.stepKey}`).toBe(true);
        }
    });

    it("use neutral wording in German, without du or Sie, a semicolon, a straight quote or a colon that hinges a sentence", () => {
        for (const { de, label } of MESSAGE_TEXTS) {
            expect(de, label).not.toMatch(FORMAL_ADDRESS);
            expect(de, label).not.toContain(";");
            expect(de, label).not.toContain('"');
            expect(de, label).not.toMatch(COLON_HINGE);
        }
    });

    it("never give a verdict: not that a site is accessible, not that the law applies or does not, not that anything is unlawful", () => {
        const steps = a11ySteps.flatMap((step) => [step.title.de, step.text.de, step.title.en, step.text.en]);

        for (const { de, en, label } of MESSAGE_TEXTS) {
            expect(en, label).not.toMatch(VERDICT_EN);
            expect(de, label).not.toMatch(VERDICT_DE);
        }

        for (const text of steps) {
            expect(text).not.toMatch(VERDICT_EN);
            expect(text).not.toMatch(VERDICT_DE);
        }
    });

    it("do not quote axe's own share of issues as a coverage number", () => {
        for (const { de, en, label } of MESSAGE_TEXTS) {
            expect(`${de} ${en}`, label).not.toMatch(AXE_SHARE);
        }
    });

    it("name a source for every rule, and a statute rule has an address, a date and a legal review", () => {
        for (const rule of accessibilityRules) {
            expect(rule.basis.length, rule.id).toBeGreaterThan(0);

            const statutes = rule.basis.filter((entry) => entry.kind === "statute");

            expect(
                rule.basis.every((entry) => entry.reference.trim() !== ""),
                rule.id,
            ).toBe(true);
            expect(
                statutes.every((entry) => STATUTE_URL.test(entry.url ?? "") && ["2026-11-27", "2026-12-21"].includes(entry.readOn ?? "")),
                rule.id,
            ).toBe(true);
            expect(statutes.length === 0 || rule.needsLegalReview, rule.id).toBe(true);
        }
    });

    it("label what axe or the runner decides as measured and everything a text search or a person has to judge as a heuristic", () => {
        expect(Object.fromEntries(accessibilityRules.map((rule) => [rule.id, rule.kind]))).toStrictEqual({
            "a11y-best-practice": "heuristic",
            "a11y-closed-regions": "measured",
            "a11y-coverage": "measured",
            "a11y-document-not-tested": "measured",
            "a11y-focus-hidden-element": "heuristic",
            "a11y-focus-not-visible": "heuristic",
            "a11y-focus-order-jump": "heuristic",
            "a11y-focus-order-visual": "heuristic",
            "a11y-keyboard-unreachable": "heuristic",
            "a11y-focus-trap": "measured",
            "a11y-info-page-authority": "heuristic",
            "a11y-info-page-axe": "measured",
            "a11y-info-page-barriers": "heuristic",
            "a11y-info-page-enforcement": "heuristic",
            "a11y-info-page-feedback": "heuristic",
            "a11y-info-page-links": "heuristic",
            "a11y-info-page-missing": "heuristic",
            "a11y-info-page-ok": "heuristic",
            "a11y-info-page-requirements": "heuristic",
            "a11y-needs-review": "heuristic",
            "a11y-needs-review-wcag22": "heuristic",
            "a11y-overlay-widget": "heuristic",
            "a11y-page-not-scanned": "measured",
            "a11y-probe-not-run": "measured",
            "a11y-reflow-horizontal-scroll": "measured",
            "a11y-text-spacing-clipped": "heuristic",
            "a11y-violation": "measured",
            "a11y-violation-wcag22": "measured",
        });
    });

    it("give every positive observation the severity ok and every finding another one", () => {
        for (const rule of accessibilityRules) {
            expect(rule.severity === "ok", rule.id).toBe(rule.messages.en.recommendation === "Nothing to do.");
        }
    });

    it("state the standard in the fixed words in the coverage statement", () => {
        const coverage = accessibilityRules.find((rule) => rule.id === "a11y-coverage");

        expect(coverage?.messages.en.observation).toContain(
            "Neither the BFSG nor its ordinance names a standard. Under § 4 BFSG, conformity with the requirements is presumed where harmonised standards are met whose references are published in the Official Journal of the European Union. This check uses WCAG 2.1 AA as its baseline.",
        );
        expect(coverage?.messages.de.observation).toContain(STANDARD_LINE.de);
    });

    it("have steps in both languages that read neutrally", () => {
        for (const step of a11ySteps) {
            for (const text of [step.title.de, step.text.de]) {
                expect(text, step.key).not.toMatch(FORMAL_ADDRESS);
                expect(text, step.key).not.toContain(";");
                expect(text, step.key).not.toMatch(COLON_HINGE);
            }

            expect(step.title.en.trim(), step.key).not.toBe("");
            expect(step.text.en.trim(), step.key).not.toBe("");
        }
    });

    it("keep the scope questions free of a verdict too", () => {
        for (const entry of SCOPE_QUESTIONS) {
            expect(`${entry.question.en} ${entry.touches.en}`, entry.id).not.toMatch(VERDICT_EN);
        }
    });
});
