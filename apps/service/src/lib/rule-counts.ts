import { RULE_COUNTS, WCAG_COVERAGE } from "../content/rule-counts";

/**
 * What the landing page says about the number of rules, read from the generated `RULE_COUNTS` (the engine's registries counted, see
 * `src/lib/site-check/rules/counts.ts` at the repository root). Nothing here holds a number of rules: the cards and the list only
 * choose which of the generated counts to show.
 */

/** The order the list names the laws in, the same as the engine's `LAWS`. A law with no rule yet is not in the generated counts, so the list is written here. */
export const LAW_ORDER = ["tdddg", "dsgvo", "ddg", "bgb-pangv", "bfsg-wcag", "ai-act", "other"] as const;

export type Law = (typeof LAW_ORDER)[number];

/** The groups of the report that each card of "Was Lanthari prüft" stands for. Every group of the engine belongs to exactly one card. */
export const CARD_GROUPS = {
    access: ["accessibility"],
    consent: ["consent"],
    doc: ["legal-pages"],
    search: ["ai", "performance", "seo", "technical"],
    shop: ["shop"],
} as const;

export type Card = keyof typeof CARD_GROUPS;

/** A group of the report as the generated counts name it. */
export type ReportGroup = (typeof CARD_GROUPS)[Card][number];

interface CardCount {
    /** The law most of the card's rules rest on, when any rule of the card names one. Other statutes do not lead. */
    lead?: { count: number; law: Law };
    total: number;
}

type GroupCounts = Readonly<Record<string, { byLaw: Readonly<Partial<Record<Law, number>>>; total: number }>>;

/** The count of any set of groups: a card of the start page, or the groups one topic page stands for. */
export const groupsCount = (names: readonly ReportGroup[], groups: GroupCounts = RULE_COUNTS.groups): CardCount => {
    const selected = names.flatMap((group) => {
        const count = groups[group];

        return count === undefined ? [] : [count];
    });
    const total = selected.reduce((sum, group) => sum + group.total, 0);
    const lead = LAW_ORDER.filter((law) => law !== "other")
        .map((law) => {
            return { count: selected.reduce((sum, group) => sum + (group.byLaw[law] ?? 0), 0), law };
        })
        .reduce<{ count: number; law: Law } | undefined>((best, next) => (next.count > (best?.count ?? 0) ? next : best), undefined);

    return lead === undefined ? { total } : { lead, total };
};

export const cardCount = (card: Card, groups: GroupCounts = RULE_COUNTS.groups): CardCount => groupsCount(CARD_GROUPS[card], groups);

/** Every law with at least one rule, in list order. A law that no rule rests on yet is not listed. */
export const lawList = (byLaw: Readonly<Partial<Record<Law, number>>> = RULE_COUNTS.byLaw): Array<{ count: number; law: Law }> =>
    LAW_ORDER.flatMap((law) => {
        const count = byLaw[law] ?? 0;

        return count > 0 ? [{ count, law }] : [];
    });

export const TOTAL_RULES: number = RULE_COUNTS.total;

/** How many WCAG success criteria (levels A and AA) have an automated rule or probe, from the generated `WCAG_COVERAGE`: the 2.2 total and the 2.1 baseline. */
export const COVERAGE = WCAG_COVERAGE;
