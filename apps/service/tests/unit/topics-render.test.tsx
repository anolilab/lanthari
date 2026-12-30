import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TopicIndex, TOPICS_INTRO, TOPICS_TITLE } from "../../src/components/topics/topic-index";
import { freeCheckLimits } from "../../src/components/topics/shared";
import { TopicPage, topicCountLine } from "../../src/components/topics/topic-page";
import { TOPIC_LIST, TOPICS } from "../../src/components/topics/topics";
import { RULE_COUNTS, WCAG_COVERAGE } from "../../src/content/rule-counts";
import type { BlogLocale } from "../../src/lib/blog/posts";
import { cardCount, CARD_GROUPS } from "../../src/lib/rule-counts";
import { topicPath } from "../../src/lib/topics/entries";
import { messages as english } from "../../src/locales/en/messages.po";
import { LIMITS } from "../../lunora/lib/public-check-limits";
import { planById } from "../../lunora/plans";
import { COMPARED_TOOLS } from "./compared-tools";

/** What a reader sees of a topic page, in both languages. The English catalog is the source one, compiled by the Lingui plugin. */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };
const LOCALES: readonly BlogLocale[] = ["de", "en"];

const render = async (node: ReactNode, locale: BlogLocale): Promise<string> => {
    const root = createRootRoute({ component: () => node });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(RouterProvider, { router })));
};

const decode = (html: string): string =>
    html
        .replaceAll(/<[^>]*>/gu, " ")
        .replaceAll("&#x27;", "'")
        .replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&")
        .replaceAll(/\s+/gu, " ");

const page = async (id: (typeof TOPIC_LIST)[number]["id"], locale: BlogLocale, extra: Partial<Parameters<typeof TopicPage>[0]> = {}): Promise<string> =>
    render(createElement(TopicPage, { locale, posts: [{ slug: "was-ein-website-check-von-aussen-sieht", title: "Ein Beitrag" }], topic: TOPICS[id], ...extra }), locale);

describe("every topic page", () => {
    for (const locale of LOCALES) {
        for (const topic of TOPIC_LIST) {
            describe(`${topic.id} in ${locale}`, () => {
                it("has one H1 that names the subject, the check form, the sample report and the call to the account", async () => {
                    const html = await page(topic.id, locale);

                    expect(html.match(/<h1[ >]/gu)).toHaveLength(1);
                    expect(html).toContain(i18nOf[locale]._(topic.title).replace(/\.$/u, ""));
                    expect(html).toContain(`action="${locale === "en" ? "/en" : ""}/check"`);
                    expect(html).toContain('name="address"');
                    expect(html).toContain(i18nOf[locale]._(topic.formLabel));
                    expect(html).toContain(`href="${locale === "en" ? "/en" : ""}/example-report"`);
                    expect(html).toContain('href="/auth/sign-up"');
                    expect(html).toContain(locale === "en" ? 'href="/en/checks"' : 'href="/pruefen"');
                });

                it("says the check is free, needs no account and what its limits are, and promises no time", async () => {
                    const text = decode(await page(topic.id, locale));

                    expect(text).toContain(freeCheckLimits(i18nOf[locale]));
                    expect(text).toContain(locale === "en" ? "The check is free and needs no account." : "Die Prüfung ist kostenlos und braucht kein Konto.");
                    expect(text).not.toMatch(/\bMinuten\b|\bminutes?\b|\bSekunden\b|\bseconds\b|in 60|sofort|instant/iu);
                });

                it("names the rules it shows by their titles in the page's language", async () => {
                    const text = decode(await page(topic.id, locale));

                    for (const rule of topic.rules) {
                        expect(text).toContain(locale === "en" ? rule.en : rule.de);
                        expect(text).not.toContain(locale === "en" ? rule.de : rule.en);
                    }
                });

                it("links the related topics in its own section and the articles it was given", async () => {
                    const html = await page(topic.id, locale);

                    for (const id of topic.related) {
                        expect(html).toContain(`href="${topicPath(locale, id)}"`);
                    }

                    expect(html).toContain(`href="${locale === "en" ? "/en" : ""}/blog/was-ein-website-check-von-aussen-sieht"`);
                });

                it("says nothing of other tools, makes no promise of compliance and names no price, rating or review", async () => {
                    const text = decode(await page(topic.id, locale));

                    expect(text).not.toMatch(/rechtssicher|konform|garantiert|abmahnsicher|compliant|compliance|conformant|conformance|guarantee/iu);
                    expect(text).not.toMatch(COMPARED_TOOLS);
                    expect(text).not.toMatch(/€|\bEuro\b|\bSterne\b|\bstars?\b|Bewertung|reviews?\b|Testimonial/iu);
                });

                it("shows the questions of the FAQ it also gives to search engines", async () => {
                    const text = decode(await page(topic.id, locale));

                    for (const item of topic.faq({ coverage: WCAG_COVERAGE })) {
                        expect(text).toContain(i18nOf[locale]._(item.question));
                    }
                });
            });
        }
    }

    it("has the English text where the German one is: no English page shows a German sentence of its own", async () => {
        for (const topic of TOPIC_LIST) {
            const german = decode(await page(topic.id, "de"));
            const englishText = decode(await page(topic.id, "en"));

            expect(englishText).not.toContain(i18nOf.de._(topic.intro));
            expect(german).not.toContain(i18nOf.en._(topic.intro));
            expect(i18nOf.en._(topic.intro)).not.toBe(i18nOf.de._(topic.intro));
        }
    });

    it("says nothing about the language of the report, because the free check answers in the visitor's language", async () => {
        for (const locale of LOCALES) {
            const text = decode(await page("shop", locale));

            expect(text).not.toMatch(/currently in German|zurzeit auf Deutsch|auf Deutsch|in German/u);
        }

        expect(decode(await render(createElement(TopicIndex, { locale: "en" }), "en"))).not.toMatch(/in German/u);
    });
});

describe("the numbers on the pages", () => {
    it("state the limits of the free check from the constants the server enforces, in each language's number format", () => {
        const de = freeCheckLimits(i18nOf.de);
        const en = freeCheckLimits(i18nOf.en);

        expect(de).toContain(`${LIMITS.hourPerVisitor} Prüfungen pro Stunde und ${LIMITS.dayPerVisitor} pro Tag`);
        expect(de).toContain(`${new Intl.NumberFormat("de").format(LIMITS.globalPerMonth)} im Monat`);
        expect(en).toContain(`${LIMITS.hourPerVisitor} checks per hour and ${LIMITS.dayPerVisitor} per day`);
        expect(en).toContain(`${new Intl.NumberFormat("en").format(LIMITS.globalPerMonth)} a month`);
        expect(`${de} ${en}`).not.toMatch(/kostenlos für immer|free forever|forever|immer kostenlos/iu);
    });

    it("come from the generated rule counts: the count line is the group's total, and changes with it", () => {
        for (const locale of LOCALES) {
            const i18n = i18nOf[locale];
            const real = topicCountLine(i18n, CARD_GROUPS.consent);
            const changed = topicCountLine(i18n, CARD_GROUPS.consent, { ...RULE_COUNTS.groups, consent: { byLaw: { dsgvo: 4, tdddg: 15 }, total: 424 } });

            expect(real).toContain(String(RULE_COUNTS.groups.consent.total));
            expect(changed).toContain("424 ");
            expect(changed).not.toContain(String(RULE_COUNTS.groups.consent.total));
        }
    });

    it("lead the line of a group with the law most of its rules rest on, from the counts", () => {
        expect(topicCountLine(i18nOf.de, CARD_GROUPS.consent)).toContain(`${RULE_COUNTS.groups.consent.byLaw.tdddg} zum TDDDG`);
        expect(topicCountLine(i18nOf.en, CARD_GROUPS.consent)).toContain(`${RULE_COUNTS.groups.consent.byLaw.tdddg} of them under the TDDDG`);
    });

    it("count the search page on the search group and the technical page on the technical and load-time groups, the group on AI assistants included, which together are the start page's one card", () => {
        const { ai, performance, seo, technical } = RULE_COUNTS.groups;

        expect(topicCountLine(i18nOf.de, TOPICS["search"].groups)).toContain(`${seo.total} Regeln`);
        expect(topicCountLine(i18nOf.de, TOPICS["technical"].groups)).toContain(`${ai.total + performance.total + technical.total} Regeln`);
        expect(ai.total + seo.total + performance.total + technical.total).toBe(cardCount("search").total);
    });

    it("show the page's own rule count in the rendered page", async () => {
        const html = decode(await page("cookie-banner", "de"));

        expect(html).toContain(`Das Regelwerk hat zu diesem Thema ${RULE_COUNTS.groups.consent.total} Regeln`);
    });

    it("change in the rendered page when the counts change", async () => {
        const html = decode(await page("shop", "de", { groups: { ...RULE_COUNTS.groups, shop: { byLaw: { "bgb-pangv": 20 }, total: 777 } } }));

        expect(html).toContain("777 Regeln, davon 20 zum BGB und zur PAngV");
        expect(html).not.toContain(`${RULE_COUNTS.groups.shop.total} Regeln`);
    });

    it("say for how many WCAG criteria the ruleset has an automatic rule, from the generated coverage, and nothing else", async () => {
        const { automated, baselineAutomated, baselineTotal, total } = WCAG_COVERAGE;
        const german = decode(await page("accessibility", "de"));
        const englishText = decode(await page("accessibility", "en"));

        expect(german).toContain(`${automated} von ${total} Erfolgskriterien der WCAG 2.2`);
        expect(german).toContain(`${baselineAutomated} von ${baselineTotal}`);
        expect(englishText).toContain(`${automated} of ${total} success criteria of WCAG 2.2`);

        const changed = decode(await page("accessibility", "de", { context: { coverage: { automated: 91, baselineAutomated: 7, baselineTotal: 8, total: 99 } } }));

        expect(changed).toContain("91 von 99 Erfolgskriterien");
        expect(changed).not.toContain(`${automated} von ${total} Erfolgskriterien`);
    });

    it("state the pages the free check reads from the plan, not from a typed number", async () => {
        const pages = planById("free").limits.pagesPerCheck;

        expect(decode(await page("shop", "de"))).toContain(`bis zu ${pages} weitere Seiten`);
        expect(decode(await page("search", "en"))).toContain(`up to ${pages} further pages`);
    });

    it("say 'N von M' of the WCAG and never claim full coverage", async () => {
        for (const locale of LOCALES) {
            const text = decode(await page("accessibility", locale));

            expect(text).not.toMatch(/vollständig|alle Kriterien|full WCAG|all criteria|100 ?%/iu);
        }
    });
});

describe("the head and the index", () => {
    it("promise no compliance and name no other tool either", async () => {
        const words = /rechtssicher|konform|garantiert|abmahnsicher|compliant|compliance|conformant|conformance|guarantee/iu;

        for (const locale of LOCALES) {
            const i18n = i18nOf[locale];
            const head = [...TOPIC_LIST.flatMap((topic) => [i18n._(topic.headTitle), i18n._(topic.headDescription), i18n._(topic.navText)]), i18n._(TOPICS_TITLE), i18n._(TOPICS_INTRO)];
            const index = decode(await render(createElement(TopicIndex, { locale }), locale));

            for (const text of [...head, index]) {
                expect(text).not.toMatch(words);
                expect(text).not.toMatch(COMPARED_TOOLS);
            }
        }
    });
});

/**
 * What a page may not say about the free check, because the code does not do it: the free check reads pages. It opens no order process, gets no
 * answers of the owner, asks no registry for the domain and checks no links, so no rule that needs one of these can report in it
 * (`topic-rules.test.ts` checks the named rules against the engine's sources). Each pattern is a claim an earlier version of a page made.
 */
const FALSE_CLAIMS: ReadonlyArray<readonly [string, RegExp]> = [
    ["a general figure for the WCAG instead of the ruleset's coverage", /lassen sich (?:zumindest teilweise )?automatisch prüfen|can be checked automatically/iu],
    ["the whole website as what the form checks", /für die ganze Website|for the whole website/iu],
    ["a fixed label for what the text search found", /nie „fehlt“|never says “missing”|steht „per Textsuche nicht gefunden“|says “not found by text search”/iu],
    ["a domain lookup that the free check does not make (it does look up the SPF and DMARC records, and does not look up when the domain expires)", /Domain-Abfrage|domain lookup|keine Domain-Abfrage|runs neither/iu],
    ["domain expiry as something the check looks at", /Domain-Ablauf|Domain bald ablauf|Zertifikat und Domain|domain expir|certificate and domain|domain (?:and|or) certificate/iu],
    ["a cancellation button, which waits for the owner's answer about subscriptions", /Kündigungsschaltfläche|Widerruf und Kündigung|cancellation button|withdrawal and cancellation/iu],
    ["a question that is never a finding", /nicht als Befund|not as a finding/iu],
    ["a link rule that compares with every page", /von jeder Seite aus verlinkt|linked from every page(?! read)/iu],
    ["the probes on one page or on an unnamed number", /auf den ersten dieser Seiten|on the first of these pages/iu],
    ["a register question that is never an observation", /offene Frage an dich und keine Beobachtung|open question to you and not an observation/iu],
    ["a pointer to an article that may not be there", /im Blog weiter unten|in the blog below/iu],
];

/** A sentence that names the order process or the checkout must say that the check does not do it. */
const ORDER_PROCESS = /Bestell|\border (?:process|button)|checkout/iu;
const NEGATION = /\bnicht|\bkein|\bnichts\b|\bnot\b|\bno\b|\bnothing\b|\bnever\b|n't/iu;

describe("what the pages claim about the free check", () => {
    const surfaces = async (locale: BlogLocale): Promise<string[]> => {
        const i18n = i18nOf[locale];
        const pages = await Promise.all(TOPIC_LIST.map(async (topic) => decode(await page(topic.id, locale))));
        const heads = TOPIC_LIST.flatMap((topic) => [i18n._(topic.headTitle), i18n._(topic.headDescription), i18n._(topic.navText), i18n._(topic.navTitle)]);
        const index = decode(await render(createElement(TopicIndex, { locale }), locale));

        return [...pages, ...heads, index];
    };

    for (const locale of LOCALES) {
        it(`makes none of the claims an earlier version made, in ${locale}`, async () => {
            for (const text of await surfaces(locale)) {
                for (const [what, claim] of FALSE_CLAIMS) {
                    expect(text, what).not.toMatch(claim);
                }
            }
        });

        it(`names the order process only to say the check does not open it, in ${locale}`, async () => {
            for (const text of await surfaces(locale)) {
                for (const sentence of text.split(/(?<=[.!?])\s+/u).filter((entry) => ORDER_PROCESS.test(entry))) {
                    expect(sentence).toMatch(NEGATION);
                }
            }
        });

        it(`says on every page what the free check does not reach, in ${locale}`, async () => {
            for (const topic of TOPIC_LIST) {
                const text = decode(await page(topic.id, locale));

                expect(text).toMatch(locale === "en" ? /opens no order process/u : /öffnet keinen Bestellvorgang/u);
                expect(text).toMatch(locale === "en" ? /without an account/u : /ohne Konto erreicht/u);
                expect(text).toMatch(locale === "en" ? /does not look up the domain's expiry date and does not check links/u : /fragt nicht ab, wann die Domain ausläuft, und prüft keine Links/u);
            }
        });
    }

    it("says on the index, next to the rule counts, what the free check does not reach", async () => {
        for (const locale of LOCALES) {
            const text = decode(await render(createElement(TopicIndex, { locale }), locale));

            expect(text).toMatch(locale === "en" ? /opens no order process/u : /öffnet keinen Bestellvorgang/u);
            expect(text).toMatch(locale === "en" ? /does not look up the domain's expiry date and does not check links/u : /fragt nicht ab, wann die Domain ausläuft, und prüft keine Links/u);
        }
    });

    it("keeps the shop page to what the free check can report: no order button, no cancellation, no payment or delivery at checkout in its rules or its list of what it looks at", () => {
        const shop = TOPICS["shop"];
        const texts = [...shop.looksAt, ...shop.reportShows].map((descriptor) => i18nOf.de._(descriptor));

        for (const text of texts) {
            expect(text).not.toMatch(/Bestell|Kündigung|Zahlungsmittel|Lieferbeschränkung/u);
        }

        expect(shop.rules.map((rule) => rule.id)).not.toContain("shop-order-button-label-question");
    });
});

describe("what the pages say about what the report shows", () => {
    it("says on the shop page that the report lists the shop rules as not applicable when no shop was recognised", async () => {
        expect(decode(await page("shop", "de"))).toContain("führt der Bericht die Shop-Regeln als nicht zutreffend auf");
        expect(decode(await page("shop", "en"))).toContain("lists the shop rules as not applicable");
    });

    it("says on the cookie banner page that 'not tested' also means the banner was not recognised", async () => {
        expect(decode(await page("cookie-banner", "de"))).toContain("weil die Prüfung den Banner nicht erkannt hat");
        expect(decode(await page("cookie-banner", "en"))).toContain("because the check did not recognise the banner");
    });

    it("ties the login to the Agency plan, not to the free check, in German as in English", async () => {
        expect(decode(await page("accessibility", "de"))).toContain("liest Lanthari nur mit einem hinterlegten Testkonto. Das gibt es im Agency-Tarif, nicht in der kostenlosen Prüfung.");
        expect(decode(await page("accessibility", "de"))).not.toContain("liest sie mit einem hinterlegten Testkonto im Agency-Tarif");
        expect(decode(await page("accessibility", "en"))).toContain("Agency plan");
    });

    it("calls the section 'Themen' / 'Topics', not a set of separate checks", async () => {
        for (const [locale, all, more] of [["de", "Alle Themen", "Weitere Themen"], ["en", "All topics", "More topics"]] as const) {
            const text = decode(await page("shop", locale));

            expect(text).toContain(more);
            expect(text).toContain(all);
            expect(text).not.toMatch(/Alle Prüfungen|Weitere Prüfungen|All checks|More checks/u);
        }
    });
});

describe("the index of the topics", () => {
    for (const locale of LOCALES) {
        it(`lists every topic once as a link in ${locale}, with the count of its group, under one H1`, async () => {
            const html = await render(createElement(TopicIndex, { locale }), locale);
            const text = decode(html);

            expect(html.match(/<h1[ >]/gu)).toHaveLength(1);
            expect(text).toContain(locale === "en" ? "All topics" : "Alle Themen");

            for (const topic of TOPIC_LIST) {
                const path = `${locale === "en" ? "/en/checks/" : "/pruefen/"}`;

                expect(html).toContain(`href="${path}`);
                expect(text).toContain(i18nOf[locale]._(topic.navTitle));
            }

            expect(text).toContain(`${RULE_COUNTS.groups.accessibility.total}`);
        });
    }
});
