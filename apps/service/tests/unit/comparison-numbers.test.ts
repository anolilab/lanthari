import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { planById } from "../../lunora/plans";
import { RULE_COUNTS, WCAG_COVERAGE } from "../../src/content/rule-counts";

/**
 * The comparison pages state numbers that the code decides: the rules, the WCAG coverage and what a plan reads. A page that names one
 * must name the one the code holds today, as `blog-rule-counts.test.ts` does for the article on what a check sees. Each claim lists the
 * pages that carry it, so a rewording that stops a pattern from matching fails here instead of passing with nothing compared.
 */

const DIRECTORY = fileURLToPath(new URL("../../content/vergleich/", import.meta.url));
const files = readdirSync(DIRECTORY).filter((name) => name.endsWith(".mdx"));
const both = (slugs: readonly string[]): string[] => slugs.flatMap((slug) => [`${slug}.mdx`, `${slug}.en.mdx`]);
const read = (name: string): string => readFileSync(`${DIRECTORY}${name}`, "utf8");

/** The first number each match of `pattern` captures (a pattern may have one group per language). */
const numbers = (name: string, pattern: RegExp): number[] =>
    [...read(name).matchAll(pattern)].map((match) => Number(match.slice(1).find((group) => group !== undefined)));

/** Every page that carries the claim names the number the code holds, and the pages listed are exactly the ones that carry it. */
const expectClaim = (pattern: RegExp, carriers: readonly string[], expected: number): void => {
    expect(files.filter((name) => numbers(name, pattern).length > 0).toSorted()).toStrictEqual(carriers.toSorted());

    for (const name of carriers) {
        expect(numbers(name, pattern), name).toSatisfy((found: number[]) => found.length > 0 && found.every((count) => count === expected));
    }
};

const consentPages = both(["cookiebot", "cookieyes", "didomi", "iubenda", "onetrust", "usercentrics"]);
const rulesPages = both(["decareto", "eye-able"]);
const wcagPages = both(["barrierefrei-scanner", "decareto", "eye-able", "klar-barrierefrei"]);
const free = planById("free").limits;
const pro = planById("pro").limits;
const agency = planById("agency").limits;

describe("the comparison pages", () => {
    it("name the consent rules the engine counts", () => {
        expectClaim(/Gruppe ‚Einwilligung‘ gehören (\d+) Regeln|group holds (\d+) rules/g, consentPages, RULE_COUNTS.groups.consent.total);
    });

    it("name the rules in all the engine counts", () => {
        expectClaim(/^- (\d+) Regeln, die|^- (\d+) rules that/gm, rulesPages, RULE_COUNTS.total);
    });

    it("name the WCAG coverage the scan computes", () => {
        expectClaim(/Von den (\d+) Erfolgskriterien|Of the (\d+) success criteria/g, wcagPages, WCAG_COVERAGE.total);
        expectClaim(/haben (\d+) mindestens|WCAG 2\.2 at levels A and AA, (\d+) have/g, wcagPages, WCAG_COVERAGE.automated);
        expectClaim(/sind es (\d+) von \d+|it is (\d+) of \d+/g, wcagPages, WCAG_COVERAGE.baselineAutomated);
    });

    it("name the pages the free check reads besides its fixed ones", () => {
        expectClaim(/bis zu (\d+) weitere Seiten einer öffentlich|up to (\d+) further pages of a publicly/g, consentPages, free.pagesPerCheck);
    });

    it("name what each plan reads", () => {
        const pattern = /bis zu (\d+) im Tarif Free, (\d+) in Pro und (\d+) in Agency|up to (\d+) on the Free plan, (\d+) on Pro and (\d+) on Agency/g;

        for (const name of rulesPages) {
            const [match] = [...read(name).matchAll(pattern)];

            expect(
                match
                    ?.slice(1)
                    .filter((group) => group !== undefined)
                    .map(Number),
                name,
            ).toStrictEqual([free.pagesPerCheck, pro.pagesPerCheck, agency.pagesPerCheck]);
        }
    });
});
