import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import aiRules from "@/lib/site-check/rules/ai/registry";
import consentRules from "@/lib/site-check/rules/consent/registry";
import cookieRules from "@/lib/site-check/rules/cookies/registry";
import legalRules from "@/lib/site-check/rules/legal/registry";
import loginRules from "@/lib/site-check/rules/login/registry";
import performanceRules from "@/lib/site-check/rules/performance/registry";
import httpRules from "@/lib/site-check/rules/registry";
import shopRules from "@/lib/site-check/rules/shop/registry";
import type { Basis, Group, RuleDefinition } from "@/lib/site-check/types";

/**
 * How many rules each law and each report group has, counted from the rule registries. The service's landing page shows these
 * numbers; `src/cli/rule-counts.ts` writes them to the service's content folder and `counts.test.ts` fails when that file no longer
 * equals what this module counts, so a rule added to a registry changes the page without anyone typing a number.
 */

/** The laws the page names, in the order it lists them. `other` holds the statutes that are not one of the six. */
const LAWS = ["tdddg", "dsgvo", "ddg", "bgb-pangv", "bfsg-wcag", "ai-act", "other"] as const;

type Law = (typeof LAWS)[number];

/**
 * The law a source belongs to, by the start of its reference. A statute whose start is in no row stops the count: whoever adds
 * a rule for a new law decides here which bucket it counts under. A guidance row is one that the page's law names stand for:
 * the DSK guidance and the Planet49 ruling explain the TDDDG, WCAG is what the BFSG asks sites to meet. Other guidance (RFCs,
 * vendor documentation) names no law and counts for none.
 */
const STATUTE_LAWS: ReadonlyArray<readonly [string, Law]> = [
    ["TDDDG ", "tdddg"],
    ["DSGVO ", "dsgvo"],
    ["DDG ", "ddg"],
    ["BGBl. 2024 I Nr. 149 Art. 8 ", "tdddg"],
    ["BGBl. 2024 I Nr. 149 ", "ddg"],
    ["BGB ", "bgb-pangv"],
    ["EGBGB ", "bgb-pangv"],
    ["PAngV ", "bgb-pangv"],
    ["BFSG ", "bfsg-wcag"],
    ["BFSGV ", "bfsg-wcag"],
    ["Verordnung (EU) 2024/1689 ", "ai-act"],
    ["Verordnung (EU) 2017/1369 ", "other"],
    ["Verordnung (EU) 2020/740 ", "other"],
    ["Verordnung (EU) 1007/2011 ", "other"],
    ["Verordnung (EU) 2023/1542 ", "other"],
    ["Verordnung (EU) 2023/988 ", "other"],
    ["Verordnung (EU) 2024/3228 ", "other"],
    ["Durchführungsbeschluss (EU) 2016/1250 ", "dsgvo"],
    ["Durchführungsbeschluss (EU) 2023/1795 ", "dsgvo"],
    ["MStV ", "other"],
    ["ElGVG ", "ddg"],
    ["BattDG ", "other"],
    ["ElektroG ", "other"],
    ["JuSchG ", "other"],
    ["VerpackDG ", "other"],
    ["UWG ", "other"],
    ["VSBG ", "other"],
];

const GUIDANCE_LAWS: ReadonlyArray<readonly [string, Law]> = [
    ["DSK, Orientierungshilfe ", "tdddg"],
    ["EuGH C-311/18 ", "dsgvo"],
    ["EuGH C-673/17 ", "tdddg"],
    ["WCAG ", "bfsg-wcag"],
];

const lawOf = (basis: Basis): Law | undefined => {
    const reference = `${basis.reference} `;

    if (basis.kind === "statute") {
        const row = STATUTE_LAWS.find(([start]) => reference.startsWith(start));

        if (row === undefined) {
            throw new Error(`The statute "${basis.reference}" counts under no law: add it to STATUTE_LAWS in rules/counts.ts`);
        }

        return row[1];
    }

    return basis.kind === "guidance" ? GUIDANCE_LAWS.find(([start]) => reference.startsWith(start))?.[1] : undefined;
};

type ByLaw = Partial<Record<Law, number>>;

interface GroupCount {
    byLaw: ByLaw;
    total: number;
}

interface RuleCounts {
    /** Rules per law. A rule that rests on two laws counts under both, so these do not add up to `total`. */
    byLaw: ByLaw;
    groups: Partial<Record<Group, GroupCount>>;
    total: number;
}

/** What `computeCounts` reads of a rule: the registries hold rules of different inputs, so it takes the common part. */
type CountedRule = Pick<RuleDefinition<never>, "basis" | "group" | "id" | "onlyIn" | "severity">;

/** Every registry, one entry each: a new registry file under `rules/` goes here (`counts.test.ts` fails when one is missing). */
const REGISTRIES: ReadonlyArray<ReadonlyArray<CountedRule>> = [
    accessibilityRules,
    aiRules,
    consentRules,
    cookieRules,
    httpRules,
    legalRules,
    loginRules,
    performanceRules,
    shopRules,
];

const increase = (counts: ByLaw, law: Law): ByLaw => {
    return { ...counts, [law]: (counts[law] ?? 0) + 1 };
};

/**
 * The rules that can report a problem or a question. A rule whose severity is `ok` only says "fine" for something its
 * counterpart looks at, so it is not another check and is left out. So is an area-only rule (`onlyIn`): the page counts the
 * checks every visitor's site can get, and a rule that runs only for a site that stated another country and whose flag is on
 * is no such check. This is a static rule, so the page keeps its numbers until a later change decides otherwise.
 */
const computeCounts = (registries: ReadonlyArray<ReadonlyArray<CountedRule>> = REGISTRIES): RuleCounts =>
    registries
        .flat()
        .filter((candidate) => candidate.severity !== "ok" && candidate.onlyIn === undefined)
        .reduce<RuleCounts>(
            (counts, rule) => {
                const laws = new Set(rule.basis.map((basis) => lawOf(basis)).filter((law): law is Law => law !== undefined));
                const before = counts.groups[rule.group] ?? { byLaw: {}, total: 0 };

                return {
                    byLaw: [...laws].reduce(increase, counts.byLaw),
                    groups: { ...counts.groups, [rule.group]: { byLaw: [...laws].reduce(increase, before.byLaw), total: before.total + 1 } },
                    total: counts.total + 1,
                };
            },
            { byLaw: {}, groups: {}, total: 0 },
        );

export type { ByLaw, CountedRule, GroupCount, Law, RuleCounts };
export { computeCounts, GUIDANCE_LAWS, LAWS, REGISTRIES, STATUTE_LAWS };
