import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { RULE_COUNTS } from "../../src/content/rule-counts";
import { TOPIC_LIST } from "../../src/components/topics/topics";
import { cardCount } from "../../src/lib/rule-counts";
import { A11Y_SAMPLE_PAGES } from "../../lunora/plans";
import englishReference from "../../../../src/lib/site-check/report/reference-en";
import { REGISTRIES } from "../../../../src/lib/site-check/rules/counts";

/**
 * The rules a topic page names are copied from the engine's registries. The page shows the registry's own titles in both languages and
 * the registry's own references; this test fails when a registry renames a rule, changes its reference or moves it to another group.
 */

const registry = new Map(REGISTRIES.flat().map((rule) => [rule.id, rule] as const));

const engine = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../src/lib/site-check/${path}`, import.meta.url)), "utf8");

/** The source files of the rules, to see what a rule needs before it can report. */
const RULE_SOURCES = (() => {
    const root = fileURLToPath(new URL("../../../../src/lib/site-check/rules", import.meta.url));
    const files: string[] = [];
    const walk = (directory: string): void => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (entry.isDirectory()) {
                walk(`${directory}/${entry.name}`);
            } else if (entry.name.endsWith(".ts") && !/\.test\.ts$|fixtures|cases/u.test(entry.name)) {
                files.push(`${directory}/${entry.name}`);
            }
        }
    };

    walk(root);

    return files.map((file) => readFileSync(file, "utf8"));
})();

/**
 * Whether a rule can report in the free check, which reads pages only: no order process, no answers of the owner, no registry lookup for the domain, no
 * link check. A shop rule that reads a checkout or waits for the owner's "yes" to subscriptions never reports there; two rules wait for the links
 * of a service run. A page may not name such a rule as something the free check looks at.
 */
const NEEDS_MORE_THAN_PAGES = /checkout: true|subscription: true/u;
const SERVICE_RUN_ONLY = new Set(["seo-broken-links", "technical-domain-expiry"]);
const sourceOf = (id: string): string => {
    const source = RULE_SOURCES.find((text) => text.includes(`id: "${id}"`) && text.includes("evaluate"));

    expect(source, `${id} has a source file`).toBeDefined();

    return source ?? "";
};
const reportsInFreeCheck = (id: string): boolean => !SERVICE_RUN_ONLY.has(id) && !NEEDS_MORE_THAN_PAGES.test(sourceOf(id));

/** The reference as the report prints it in each language: the language's own reference, or the German one with its locator words in English. */
const printed = (basis: { kind: string; reference: string; referenceDe?: string; referenceEn?: string }): { de: string; en: string } => ({
    de: basis.referenceDe ?? basis.reference,
    en: basis.referenceEn ?? (basis.kind === "statute" || basis.kind === "guidance" ? englishReference(basis.reference) : basis.reference),
});

describe("the rules named on the topic pages", () => {
    for (const topic of TOPIC_LIST) {
        describe(topic.id, () => {
            it("names at least three rules", () => {
                expect(topic.rules.length).toBeGreaterThanOrEqual(3);
            });

            for (const named of topic.rules) {
                it(`${named.id} is a rule of the group with the titles and references the page shows`, () => {
                    const rule = registry.get(named.id) as (typeof REGISTRIES)[number][number] & { messages: Record<"de" | "en", { title: string }> };

                    expect(rule, `${named.id} is not in the registries`).toBeDefined();
                    expect(rule.severity).not.toBe("ok");
                    expect(topic.groups as readonly string[]).toContain(rule.group);
                    expect(named.de).toBe(rule.messages.de.title);
                    expect(named.en).toBe(rule.messages.en.title);
                    // A title with a placeholder is not a title a reader recognises in a report.
                    expect(named.de).not.toContain("{");

                    expect(named.basisEn).toHaveLength(named.basis.length);

                    named.basis.forEach((shown, index) => {
                        const source = rule.basis.find((basis) => (basis.referenceDe ?? basis.reference) === shown);

                        expect(source, `${named.id}: "${shown}"`).toBeDefined();
                        // The German page prints the reference as the German report does, the English page as the English report does.
                        expect(printed(source as Parameters<typeof printed>[0]).de).toBe(shown);
                        expect(named.basisEn[index], `${named.id}: "${shown}" in English`).toBe(printed(source as Parameters<typeof printed>[0]).en);
                    });
                });

                it(`${named.id} can report in the free check, which reads pages and opens no order process`, () => {
                    expect(reportsInFreeCheck(named.id)).toBe(true);
                });
            }
        });
    }

    it("sees which rules need more than the pages: the shop's order process rules and the two service-run rules", () => {
        expect(reportsInFreeCheck("shop-order-button-label-question")).toBe(false);
        expect(reportsInFreeCheck("shop-cancellation-button-missing")).toBe(false);
        expect(reportsInFreeCheck("technical-domain-expiry")).toBe(false);
        expect(reportsInFreeCheck("seo-broken-links")).toBe(false);
        expect(reportsInFreeCheck("shop-withdrawal-page-missing")).toBe(true);
    });

    it("leaves the shop page enough rules that can report in the free check", () => {
        const shopRules = REGISTRIES.flat().filter((rule) => rule.group === "shop");

        expect(shopRules.filter((rule) => reportsInFreeCheck(rule.id)).length).toBeGreaterThanOrEqual(10);
    });

    it("does not name a rule twice, on one page or across pages", () => {
        const ids = TOPIC_LIST.flatMap((topic) => topic.rules.map((rule) => rule.id));

        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe("what the pages say about the basis of a group", () => {
    it("holds for the search and technical group: no rule of the performance and search groups rests on a law, and in the technical group only the five rules on files or scripts that can be requested do (the security of processing, GDPR Art. 32)", () => {
        for (const group of ["performance", "seo"] as const) {
            expect(RULE_COUNTS.groups[group].byLaw, group).toStrictEqual({});
        }

        expect(RULE_COUNTS.groups.technical.byLaw).toStrictEqual({ dsgvo: 5 });
    });

    it("holds for the shop group: its rules rest mostly on the BGB and PAngV", () => {
        expect(cardCount("shop").lead?.law).toBe("bgb-pangv");
    });

    it("holds for the accessibility group: its rules rest mostly on the BFSG and WCAG", () => {
        expect(cardCount("access").lead?.law).toBe("bfsg-wcag");
    });
});

describe("what the pages say about the accessibility scan", () => {
    it("says as many pages as the scan selects and as many probe pages as it runs the browser tests on", () => {
        // The page says "fünf" and "five"; the scan's own constants decide what is true.
        expect(Number(/const PROBE_PAGES = (\d+);/u.exec(engine("a11y/scan-site.server.ts"))?.[1])).toBe(5);
        expect(Number(/const MAX_PAGES = (\d+);/u.exec(engine("a11y/select-pages.ts"))?.[1])).toBe(A11Y_SAMPLE_PAGES);
    });
});

describe("the blog articles the topic pages link to", () => {
    const files = new Set(readdirSync(fileURLToPath(new URL("../../content/blog", import.meta.url))));

    for (const topic of TOPIC_LIST) {
        for (const slug of topic.posts) {
            it(`${topic.id}: ${slug} exists in German and English`, () => {
                expect(files.has(`${slug}.mdx`)).toBe(true);
                expect(files.has(`${slug}.en.mdx`)).toBe(true);
            });
        }
    }
});
