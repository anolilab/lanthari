import { describe, expect, it } from "vitest";

import { REASONS } from "@/lib/site-check/report/not-run";
import catalogProblems from "@/lib/site-check/rules/catalog";
import cases from "@/lib/site-check/rules/shop/cases";
import registeredShopRules from "@/lib/site-check/rules/shop/registry";
import shopSteps from "@/lib/site-check/rules/shop/steps";
import questions from "@/lib/site-check/shop/questionnaire";
import SHOP_REASONS from "@/lib/site-check/shop/reasons";
import type { MessageValues } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { LOCALES } from "@/lib/site-check/types";

/** The rules every site is measured by. The Swiss rule (`onlyIn`) runs only for a Swiss site with its country's rules on and is held to its own tests in `switzerland.test.ts`. */
const shopRules = registeredShopRules.filter((rule) => rule.onlyIn === undefined);

/**
 * Checks over the texts and sources of every shop rule: the German wording rules, the rules for legal texts, the sources,
 * the steps, and that every registered rule has a positive and a negative case that fails without the evaluator.
 */

const FIELDS = ["observation", "recommendation", "title"] as const;
const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;
const COLON_HINGE = /: (?!\{)/;
const VERDICTS = /illegal|violat|unlawful|strictly necessary|rechtswidrig|verstößt|verstoß|unzulässig|abmahn|bußgeld|fine of|penalty/i;
const AMOUNT = /\d\s?(?:€|eur\b|euro\b)/i;
const FORBIDDEN_REFERENCE = /Nr\. 11\b|2019\/2161|2025\/1960|UWG|Wirtschaftsstraf/;
const SECTION_REFERENCE = /§|Anlage|Art\./;
/** The day the first shop sources were read, the day the sources of the goods rules (ElektroG, VerpackDG, JuSchG) were read, the day the Regulation on product safety was, and the day the sources of the labelling rules (energy label, textiles, batteries) were. */
const SOURCE_DATES = ["2026-11-27", "2026-12-05", "2026-12-20", "2026-12-21"];
/** Where a statute is read: the federal register for a German law, EUR-Lex for a Regulation of the Union and only for one. */
const GERMAN_REGISTER = "https://www.gesetze-im-internet.de/";
const EUR_LEX = "https://eur-lex.europa.eu/";

const ruleFiles = import.meta.glob<{ default: { evaluate?: unknown; id?: string } }>(["./*.ts", "!./*.test.ts"], { eager: true });

/** Every text a person reads in the shop module: rules, steps, questionnaire and reason texts, with where it comes from. */
const germanTexts = (): { source: string; text: string }[] => [
    ...shopRules.flatMap((rule) =>
        FIELDS.map((field) => {
            return { source: `${rule.id} ${field}`, text: rule.messages.de[field] };
        }),
    ),
    ...shopSteps.flatMap((step) => [
        { source: `${step.key} title`, text: step.title.de },
        { source: `${step.key} text`, text: step.text.de },
    ]),
    ...questions.flatMap((question) => [
        { source: `${question.id} question`, text: question.text.de },
        ...question.options.map((option) => {
            return { source: `${question.id} option ${option.value}`, text: option.text.de };
        }),
    ]),
    ...Object.entries(SHOP_REASONS).map(([code, text]) => {
        return { source: `reason ${code}`, text: text.de };
    }),
];

describe("shop rule registry", () => {
    it("has unique ids that start with shop-, in the group shop", () => {
        const ids = shopRules.map((rule) => rule.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toHaveLength(30);

        for (const rule of shopRules) {
            expect(rule.id.startsWith("shop-"), rule.id).toBe(true);
            expect(rule.group, rule.id).toBe("shop");
        }
    });

    it("registers every rule file", () => {
        const registered = new Set(registeredShopRules.map((rule) => rule.id));
        const defined = Object.values(ruleFiles)
            .map((module) => module.default)
            .filter((value) => typeof value === "object" && typeof value.evaluate === "function")
            .map((value) => value.id);

        expect(defined).toHaveLength(registered.size);

        for (const id of defined) {
            expect(registered.has(id ?? ""), `${id ?? "?"} is not in the registry`).toBe(true);
        }
    });

    it("only uses step keys that exist, and every step has text in both languages", () => {
        const keys = new Set(shopSteps.map((step) => step.key));

        for (const rule of registeredShopRules) {
            expect(keys.has(rule.stepKey), `${rule.id} uses the unknown step ${rule.stepKey}`).toBe(true);
        }

        for (const step of shopSteps) {
            expect(
                registeredShopRules.some((rule) => rule.stepKey === step.key),
                `${step.key} is used by no rule`,
            ).toBe(true);

            for (const locale of LOCALES) {
                expect(step.title[locale].trim(), `${step.key} ${locale} title`).not.toBe("");
                expect(step.text[locale].trim(), `${step.key} ${locale} text`).not.toBe("");
            }
        }
    });

    it("uses neutral German without du or Sie, with no semicolon, no straight quotes and no colon that hinges a sentence", () => {
        for (const { source, text } of germanTexts()) {
            expect(text, source).not.toMatch(FORMAL_ADDRESS);
            expect(text, source).not.toMatch(COLON_HINGE);
            expect(text, source).not.toContain(";");
            expect(text, source).not.toContain('"');
        }
    });

    it("states observations: no verdict word and no fine amount in any language", () => {
        for (const rule of shopRules) {
            for (const locale of LOCALES) {
                for (const field of FIELDS) {
                    expect(rule.messages[locale][field], `${rule.id} ${locale} ${field}`).not.toMatch(VERDICTS);
                    expect(rule.messages[locale][field], `${rule.id} ${locale} ${field}`).not.toMatch(AMOUNT);
                }
            }
        }
    });

    it("marks every rule for legal review and cites a statute read on the source date, with its address", () => {
        for (const rule of shopRules) {
            expect(rule.needsLegalReview, rule.id).toBe(true);
            expect(rule.basis.length, rule.id).toBeGreaterThan(0);

            for (const entry of rule.basis) {
                expect(entry.kind, rule.id).toBe("statute");
                expect(SOURCE_DATES, rule.id).toContain(entry.readOn);
                expect(
                    entry.url?.startsWith(GERMAN_REGISTER) === true ||
                        (entry.reference.startsWith("Verordnung (EU)") && entry.url?.startsWith(EUR_LEX) === true),
                    `${rule.id} ${entry.reference}`,
                ).toBe(true);
                expect(entry.reference, rule.id).toMatch(SECTION_REFERENCE);
            }
        }
    });

    it("cites only sections the research note read, never the warranty notice or the directive", () => {
        const references = shopRules.flatMap((rule) => rule.basis.map((entry) => entry.reference)).join(" | ");

        expect(references).not.toMatch(FORBIDDEN_REFERENCE);
    });

    it("keeps the kind and the state of a result together", () => {
        for (const { id, positive, state } of cases) {
            const rule = shopRules.find((candidate) => candidate.id === id);

            expect(rule, id).toBeDefined();
            expect(rule?.kind === "owner-question", id).toBe(state === "owner-question");
            expect(runRules(shopRules, positive).find((finding) => finding.ruleId === id)?.state, id).toBe(state);
        }
    });

    it("has a positive and a negative case for every rule, and the positive one fails without the evaluator", () => {
        expect(new Set(cases.map((entry) => entry.id))).toStrictEqual(new Set(shopRules.map((rule) => rule.id)));

        for (const { id, negative, negativeState, positive } of cases) {
            const rule = shopRules.find((candidate) => candidate.id === id);

            if (rule === undefined) {
                throw new Error(`${id} is not registered`);
            }

            const stub = { ...rule, evaluate: () => [] };

            expect(runRules([rule], positive).length, `${id} positive`).toBeGreaterThan(0);
            expect(runRules([stub], positive), `${id} fails without the evaluator`).not.toStrictEqual(runRules([rule], positive));
            expect(
                runRules([rule], negative).map((finding) => finding.state),
                `${id} negative`,
            ).toStrictEqual(negativeState === undefined ? [] : [negativeState]);
        }
    });

    it("has a complete catalog for every rule, filled by the values its positive case returns", () => {
        for (const { id, positive } of cases) {
            const rule = shopRules.find((candidate) => candidate.id === id);

            if (rule === undefined) {
                throw new Error(`${id} is not registered`);
            }

            const samples: MessageValues[] = runRules([rule], positive).map((finding) => finding.values);

            expect(catalogProblems(rule, samples), id).toStrictEqual([]);
        }
    });

    it("gives both languages to every questionnaire question and every reason text", () => {
        for (const question of questions) {
            for (const locale of LOCALES) {
                expect(question.text[locale].trim(), `${question.id} ${locale}`).not.toBe("");
                expect(
                    question.options.every((option) => option.text[locale].trim() !== ""),
                    `${question.id} ${locale} options`,
                ).toBe(true);
            }
        }

        for (const text of Object.values(SHOP_REASONS)) {
            for (const locale of LOCALES) {
                expect(text[locale].trim()).not.toBe("");
            }
        }
    });

    it("only gives not-run results a reason that the shared list or the shop list has a text for", () => {
        const known = new Set([...Object.keys(REASONS), ...Object.keys(SHOP_REASONS)]);
        const scans = cases.flatMap((entry) => [entry.positive, entry.negative]);

        const notRun = scans
            .flatMap((scan) => runRules(shopRules, scan))
            .filter((finding) => finding.state === "not-tested" || finding.state === "not-applicable");

        expect(notRun.length).toBeGreaterThan(0);
        expect(
            notRun.filter((finding) => !known.has(String(finding.values.reason))).map((finding) => `${finding.ruleId} ${String(finding.values.reason)}`),
        ).toStrictEqual([]);
    });
});
