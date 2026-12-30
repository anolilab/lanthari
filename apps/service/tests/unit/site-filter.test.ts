import { describe, expect, it } from "vitest";

import { matchesFilter, SITE_FILTERS } from "../../src/lib/site-filter";

/** The overview's figures and the list they lead to go by this one rule. */

type Site = Parameters<typeof matchesFilter>[0];

const site = (facts: Partial<Site>): Site => ({ paused: false, verification: { state: "verified" }, ...facts }) as Site;
const lastRun = (facts: { newCount: number; state: string }): Partial<Site> => ({ lastRun: facts }) as unknown as Partial<Site>;
const filtersOf = (facts: Partial<Site>): string[] => SITE_FILTERS.filter((filter) => matchesFilter(site(facts), filter));

describe("which figures count a website", () => {
    it.each<[string, Partial<Site>, string[]]>([
        ["one that is checked and has no news", lastRun({ newCount: 0, state: "complete" }), ["active"]],
        ["a partial check with something new", lastRun({ newCount: 2, state: "partial" }), ["new", "active", "partial"]],
        ["one its owner paused", { paused: true, pauseReason: "owner" }, ["paused"]],
        ["one that waits for its proof, which pauses it", { paused: true, pauseReason: "verification", verification: { state: "pending" } } as Partial<Site>, ["pending"]],
        ["one that lost its proof", { paused: true, pauseReason: "verification", verification: { state: "lost" } } as Partial<Site>, ["paused"]],
        ["one that waits for its proof and was paused by its owner", { paused: true, pauseReason: "owner", verification: { state: "pending" } } as Partial<Site>, ["pending", "paused"]],
    ])("%s", (_name, facts, filters) => {
        expect(filtersOf(facts)).toStrictEqual(filters);
    });
});
