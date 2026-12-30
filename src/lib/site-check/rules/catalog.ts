import { formatMessage } from "@/lib/site-check/message";
import type { Locale, MessageValues, RuleDefinition } from "@/lib/site-check/types";
import { LOCALES } from "@/lib/site-check/types";

const FIELDS = ["observation", "recommendation", "title"] as const;

type Field = (typeof FIELDS)[number];

const formatProblem = (text: string, values: MessageValues): string | undefined => {
    try {
        formatMessage(text, values);

        return undefined;
    } catch (error) {
        return error instanceof Error ? error.message : "cannot be formatted";
    }
};

const fieldProblems = <Input>(rule: RuleDefinition<Input>, locale: Locale, field: Field, sampleValues: MessageValues[]): string[] => {
    const text = rule.messages[locale][field];

    if (text.trim() === "") {
        return [`${rule.id} ${locale} ${field}: empty`];
    }

    return sampleValues
        .map((values) => formatProblem(text, values))
        .filter((problem): problem is string => problem !== undefined)
        .map((problem) => `${rule.id} ${locale} ${field}: ${problem}`);
};

const germanProblems = <Input>(rule: RuleDefinition<Input>): string[] =>
    FIELDS.flatMap((field) => {
        const text = rule.messages.de[field];

        return [
            text.includes(";") ? `${rule.id} de ${field}: semicolon` : "",
            text.includes('"') ? `${rule.id} de ${field}: straight quotes, use „…“` : "",
        ].filter(Boolean);
    });

const RECIPE_FIELDS = ["change", "verify"] as const;

/**
 * A recipe, when the rule has one: both languages filled, the German writing rules, and the legal flag. Whether a rule must
 * have one is the coverage test's question (`fix-coverage.test.ts`), not this one's.
 */
const recipeProblems = <Input>(rule: RuleDefinition<Input>): string[] => {
    const { fix } = rule;

    if (fix === undefined) {
        return [];
    }

    const texts = RECIPE_FIELDS.flatMap((field) =>
        LOCALES.map((locale) => {
            return { field, locale, text: fix[field][locale] };
        }),
    );
    const notes = (fix.examples ?? []).flatMap((example, index) =>
        example.note
            ? LOCALES.map((locale) => {
                  return { field: `example ${String(index)} note`, locale, text: example.note?.[locale] ?? "" };
              })
            : [],
    );

    return [
        ...(rule.severity === "ok" ? [`${rule.id}: an ok rule has nothing to fix`] : []),
        ...(rule.needsLegalReview && fix.requiresHumanReview !== true ? [`${rule.id} fix: needs requiresHumanReview, the rule needs legal review`] : []),
        ...((fix.examples?.length ?? 0) > 2 ? [`${rule.id} fix: at most two examples`] : []),
        ...[...texts, ...notes].flatMap(({ field, locale, text }) => [
            text.trim() === "" ? `${rule.id} ${locale} fix ${field}: empty` : "",
            locale === "de" && text.includes(";") ? `${rule.id} de fix ${field}: semicolon` : "",
            locale === "de" && text.includes('"') ? `${rule.id} de fix ${field}: straight quotes, use „…“` : "",
        ]),
    ].filter(Boolean);
};

/**
 * The catalog check every rule test runs: both languages are complete, every placeholder gets a value from the sample
 * results, and the German text keeps to the writing rules a machine can check (no semicolons, no straight quotes).
 * Returns the problems found; a rule test expects an empty list.
 */
const catalogProblems = <Input>(rule: RuleDefinition<Input>, sampleValues: MessageValues[]): string[] => [
    ...(sampleValues.length === 0 ? [`${rule.id}: needs at least one sample result`] : []),
    ...LOCALES.flatMap((locale) => FIELDS.flatMap((field) => fieldProblems(rule, locale, field, sampleValues))),
    ...germanProblems(rule),
    ...recipeProblems(rule),
];

export default catalogProblems;
