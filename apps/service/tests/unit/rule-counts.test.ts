import { describe, expect, it } from "vitest";

import { RULE_COUNTS } from "../../src/content/rule-counts";
import { CARD_GROUPS, cardCount, LAW_ORDER, lawList } from "../../src/lib/rule-counts";

const groupsOfCards: string[] = Object.values(CARD_GROUPS).flat();

describe("rule counts on the landing page", () => {
    it("give every group of the engine to exactly one card, so no rule is missing from the cards", () => {
        const known = Object.keys(RULE_COUNTS.groups).sort();

        expect([...groupsOfCards].sort()).toStrictEqual(known);
        expect(new Set(groupsOfCards).size).toBe(groupsOfCards.length);
    });

    it("add up on the cards to the generated total", () => {
        const sum = (Object.keys(CARD_GROUPS) as Array<keyof typeof CARD_GROUPS>).reduce((total, card) => total + cardCount(card).total, 0);

        expect(sum).toBe(RULE_COUNTS.total);
    });

    it("lead a card with the law most of its rules rest on, and with none when no rule names one", () => {
        const groups = {
            consent: { byLaw: { dsgvo: 4, other: 9, tdddg: 15 }, total: 20 },
            performance: { byLaw: {}, total: 7 },
            seo: { byLaw: {}, total: 3 },
            technical: { byLaw: {}, total: 5 },
        };

        expect(cardCount("consent", groups)).toStrictEqual({ lead: { count: 15, law: "tdddg" }, total: 20 });
        expect(cardCount("search", groups)).toStrictEqual({ total: 15 });
    });

    it("list the laws that have a rule, in the order the page names them, from the generated counts", () => {
        expect(lawList({ ddg: 3, dsgvo: 5, tdddg: 2 })).toStrictEqual([
            { count: 2, law: "tdddg" },
            { count: 5, law: "dsgvo" },
            { count: 3, law: "ddg" },
        ]);
        expect(lawList().map((entry) => entry.count)).toStrictEqual(lawList().map((entry) => RULE_COUNTS.byLaw[entry.law]));
        expect(Object.keys(RULE_COUNTS.byLaw).every((law) => (LAW_ORDER as readonly string[]).includes(law))).toBe(true);
    });
});
