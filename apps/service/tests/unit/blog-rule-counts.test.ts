import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { formatPostDate } from "../../src/components/blog/post-meta";
import { RULE_COUNTS } from "../../src/content/rule-counts";

/** A post that names the number of rules must name the one the engine counts today (the generated `RULE_COUNTS`), not the one of the day it was written. */

const POST = "../../content/blog/was-ein-website-check-von-aussen-sieht";
const read = (suffix: string): string => readFileSync(new URL(`${POST}${suffix}.mdx`, import.meta.url), "utf8");
const { groups, total } = RULE_COUNTS;
const searchAndTech = groups.performance.total + groups.seo.total + groups.technical.total;

/** The engine's version and its date, read from its source: the service imports no engine code. */
const VERSION_SOURCE = readFileSync(new URL("../../../../src/lib/site-check/version.ts", import.meta.url), "utf8");
const RULES_VERSION = /^const RULES_VERSION = (\d+);$/mu.exec(VERSION_SOURCE)?.[1];
const RULES_AS_OF = /^const RULES_AS_OF = "([\d-]+)";$/mu.exec(VERSION_SOURCE)?.[1];
const asOf = (locale: string): string => formatPostDate(RULES_AS_OF ?? "", locale);

/** The number that opens the last column of the table row that starts with the group's name ("17, davon 15 zum TDDDG" gives 17). */
const countOf = (text: string, group: string): string | undefined =>
    new RegExp(String.raw`^\| ${group}\s*\|.*\|\s*(\d+)(?:,[^|]*)?\s*\|$`, "m").exec(text)?.[1];

/** The number after "davon" or "of which" in the same cell ("17, davon 15 zum TDDDG" gives 15), or undefined when the cell has only the total. */
const shareOf = (text: string, group: string): string | undefined =>
    new RegExp(String.raw`^\| ${group}\s*\|.*\|\s*\d+,\s*(?:davon|of which)\s*(\d+)[^|]*\|$`, "m").exec(text)?.[1];

/** The group of each table row and the law its "of which" share counts, as `RULE_COUNTS` counts them. */
const SHARES: Record<string, number | undefined> = {
    Barrierefreiheit: groups.accessibility.byLaw["bfsg-wcag"],
    Consent: groups.consent.byLaw.tdddg,
    Einwilligung: groups.consent.byLaw.tdddg,
    "Impressum und Datenschutz": groups["legal-pages"].byLaw.dsgvo,
    "Legal notice and privacy": groups["legal-pages"].byLaw.dsgvo,
    Accessibility: groups.accessibility.byLaw["bfsg-wcag"],
    "Shop obligations": groups.shop.byLaw["bgb-pangv"],
    "Shop-Pflichten": groups.shop.byLaw["bgb-pangv"],
};

const expectShares = (text: string, rows: string[]): void => {
    for (const row of rows) {
        expect(shareOf(text, row), row).toBe(String(SHARES[row]));
    }
};

describe("the post on what a website check sees", () => {
    it("names the total and the counts of its groups as the engine counts them, in German", () => {
        const text = read("");

        expect(text).toContain(`sind es zusammen ${String(total)}.`);
        expect(countOf(text, "Suche und Technik")).toBe(String(searchAndTech));
        expect(countOf(text, "Einwilligung")).toBe(String(groups.consent.total));
        expect(countOf(text, "Impressum und Datenschutz")).toBe(String(groups["legal-pages"].total));
        expect(countOf(text, "Barrierefreiheit")).toBe(String(groups.accessibility.total));
        expect(countOf(text, "Shop-Pflichten")).toBe(String(groups.shop.total));
        expectShares(text, ["Einwilligung", "Impressum und Datenschutz", "Barrierefreiheit", "Shop-Pflichten"]);
    });

    it("names the version of the ruleset that the engine has today, with its date, in both languages", () => {
        expect(RULES_VERSION).toBeDefined();
        expect(read("")).toContain(`am ${asOf("de")} ist es Version ${String(RULES_VERSION)}.`);
        expect(read(".en")).toContain(`On ${asOf("en")} the ruleset is at version ${String(RULES_VERSION)}.`);
    });

    it("names the same in English", () => {
        const text = read(".en");

        expect(text).toContain(`there are ${String(total)} rules in total.`);
        expect(countOf(text, "Search and tech")).toBe(String(searchAndTech));
        expect(countOf(text, "Consent")).toBe(String(groups.consent.total));
        expect(countOf(text, "Legal notice and privacy")).toBe(String(groups["legal-pages"].total));
        expect(countOf(text, "Accessibility")).toBe(String(groups.accessibility.total));
        expect(countOf(text, "Shop obligations")).toBe(String(groups.shop.total));
        expectShares(text, ["Consent", "Legal notice and privacy", "Accessibility", "Shop obligations"]);
    });
});
