import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { describe, expect, it } from "vitest";

import { TOPIC_LIST, TOPICS } from "../../src/components/topics/topics";
import { topicFaqJsonLd, topicHead, topicIndexHead } from "../../src/components/topics/topic-head";
import { isTopicPagesIndexed, readTopicPagesIndexed } from "../../src/lib/topics/indexing";
import { SITE_URL } from "../../src/brand";
import { CARD_GROUPS } from "../../src/lib/rule-counts";
import { localeOfTopicPath, TOPIC_IDS, TOPIC_SLUGS, topicIdOfSlug, topicPath, topicSitemapEntries, topicTwinPath } from "../../src/lib/topics/entries";
import getLocaleFromRequest from "../../src/lib/intl/server";
import { buildSitemap } from "../../src/lib/sitemap";
import { messages as english } from "../../src/locales/en/messages.po";

const german = setupI18n({ locale: "de", messages: { de: {} } });
const englishI18n = setupI18n({ locale: "en", messages: { en: english } });
const LOCALES = ["de", "en"] as const;
const i18nOf = { de: german, en: englishI18n };

describe("the addresses of the topic section", () => {
    it("gives each topic its own address in each language, and no two topics share one", () => {
        for (const locale of LOCALES) {
            const paths = TOPIC_IDS.map((id) => topicPath(locale, id));

            expect(new Set(paths).size).toBe(TOPIC_IDS.length);
        }

        expect(topicPath("de")).toBe("/pruefen");
        expect(topicPath("en")).toBe("/en/checks");
        expect(topicPath("de", "accessibility")).toBe("/pruefen/barrierefreiheit");
        expect(topicPath("en", "accessibility")).toBe("/en/checks/accessibility");
    });

    it("never uses the address of the service's own accessibility statement or of the free check", () => {
        for (const locale of LOCALES) {
            for (const id of TOPIC_IDS) {
                expect(topicPath(locale, id)).not.toBe("/accessibility");
                expect(topicPath(locale, id)).not.toBe("/check");
            }
        }
    });

    it("finds the topic behind a slug in its own language only", () => {
        expect(topicIdOfSlug("de", "barrierefreiheit")).toBe("accessibility");
        expect(topicIdOfSlug("en", "barrierefreiheit")).toBeUndefined();
        expect(topicIdOfSlug("en", "shop-duties")).toBe("shop");
        expect(topicIdOfSlug("de", "shop-duties")).toBeUndefined();
    });

    it("splits the card of search and technical basics between two pages that count different groups, so the old address is a 404 and the groups are counted once", () => {
        expect(topicPath("de", "search")).toBe("/pruefen/suche");
        expect(topicPath("en", "search")).toBe("/en/checks/search");
        expect(topicPath("de", "technical")).toBe("/pruefen/technik");
        expect(topicPath("en", "technical")).toBe("/en/checks/technical-basics");
        expect(topicIdOfSlug("de", "suche-technik")).toBeUndefined();
        expect(topicIdOfSlug("en", "search-technical")).toBeUndefined();

        const shared = [...TOPICS["search"].groups, ...TOPICS["technical"].groups];

        expect(new Set(shared).size).toBe(shared.length);
        expect([...shared].sort()).toStrictEqual([...CARD_GROUPS.search].sort());
    });

    it("reads the language from the address, and leaves /check and look-alikes alone", () => {
        expect(localeOfTopicPath("/pruefen")).toBe("de");
        expect(localeOfTopicPath("/pruefen/barrierefreiheit")).toBe("de");
        expect(localeOfTopicPath("/en/checks")).toBe("en");
        expect(localeOfTopicPath("/en/checks/accessibility")).toBe("en");
        expect(localeOfTopicPath("/check")).toBeUndefined();
        expect(localeOfTopicPath("/checksum")).toBeUndefined();
        expect(localeOfTopicPath("/pruefen-x")).toBeUndefined();
        expect(localeOfTopicPath("/blog/pruefen")).toBeUndefined();
    });

    it("serves a request in the language of the address, whatever the cookie and the browser say", () => {
        const request = (path: string): Request => new Request(`${SITE_URL}${path}`, { headers: { "accept-language": "de", cookie: "locale=de" } });

        expect(getLocaleFromRequest(request("/en/checks/accessibility"))).toBe("en");
        expect(getLocaleFromRequest(request("/en/checks"))).toBe("en");
        expect(getLocaleFromRequest(new Request(`${SITE_URL}/pruefen/barrierefreiheit`, { headers: { "accept-language": "en", cookie: "locale=en" } }))).toBe("de");
    });

    it("has an English twin for every German page and a German twin for every English page", () => {
        for (const id of TOPIC_IDS) {
            const de = topicPath("de", id);
            const en = topicPath("en", id);

            expect(topicTwinPath(de, "en")).toBe(en);
            expect(topicTwinPath(en, "de")).toBe(de);
            expect(topicTwinPath(de, "de")).toBe(de);
            expect(TOPIC_SLUGS[id].de).not.toBe("");
            expect(TOPIC_SLUGS[id].en).not.toBe("");
        }

        expect(topicTwinPath("/pruefen", "en")).toBe("/en/checks");
        expect(topicTwinPath("/en/checks/", "de")).toBe("/pruefen");
        // An unknown slug goes to the index of the other language, not to a 404.
        expect(topicTwinPath("/pruefen/unbekannt", "en")).toBe("/en/checks");
        expect(topicTwinPath("/check", "en")).toBeUndefined();
        expect(topicTwinPath("/blog/x", "en")).toBeUndefined();
    });
});

describe("the sitemap", () => {
    const xml = buildSitemap(SITE_URL, topicSitemapEntries(true));

    it("lists both indexes and every topic page in both languages", () => {
        for (const locale of LOCALES) {
            expect(xml).toContain(`<loc>${SITE_URL}${topicPath(locale)}</loc>`);

            for (const id of TOPIC_IDS) {
                expect(xml).toContain(`<loc>${SITE_URL}${topicPath(locale, id)}</loc>`);
            }
        }

        expect(topicSitemapEntries(true)).toHaveLength(2 * (TOPIC_IDS.length + 1));
    });

    it("is part of the sitemap route, through the list of public sections", () => {
        const route = readFileSync(new URL("../../src/routes/sitemap[.]xml.tsx", import.meta.url), "utf8");

        expect(route).toContain("publicSitemapEntries(");
        expect(route).toContain("readSiteFlags()");
    });
});

describe("the switch TOPIC_PAGES_INDEXED", () => {
    it("is on only for the value 1; absent or anything else is off", () => {
        expect(isTopicPagesIndexed("1")).toBe(true);

        for (const value of [undefined, "", "0", "true", "yes", " 1", "1 "]) {
            expect(isTopicPagesIndexed(value)).toBe(false);
        }
    });

    it("is off when the Worker has no such variable, as in a deployment that never set it", async () => {
        expect(await readTopicPagesIndexed()).toBe(false);
    });

    it("keeps every topic page and both indexes out of the sitemap when off, and lists all of them in both languages when on", () => {
        expect(topicSitemapEntries(false)).toStrictEqual([]);
        expect(buildSitemap(SITE_URL, topicSitemapEntries(false))).not.toMatch(/\/(?:pruefen|checks)/u);

        const xml = buildSitemap(SITE_URL, topicSitemapEntries(true));

        expect(topicSitemapEntries(true)).toHaveLength(2 * (TOPIC_IDS.length + 1));

        for (const locale of LOCALES) {
            expect(xml).toContain(`<loc>${SITE_URL}${topicPath(locale)}</loc>`);

            for (const id of TOPIC_IDS) {
                expect(xml).toContain(`<loc>${SITE_URL}${topicPath(locale, id)}</loc>`);
            }
        }
    });

    const robots = (head: { meta: Array<Record<string, string>> }): string | undefined => head.meta.find((entry) => entry["name"] === "robots")?.["content"];

    it("puts noindex on every topic page and both indexes when off, and keeps canonical and the language links", () => {
        for (const locale of LOCALES) {
            const heads = [topicIndexHead({ i18n: i18nOf[locale], locale }), ...TOPIC_IDS.map((id) => topicHead({ i18n: i18nOf[locale], id, locale }))];

            for (const head of heads) {
                expect(robots(head)).toBe("noindex, follow");
                expect(head.links.filter((link) => link.rel === "canonical")).toHaveLength(1);
                expect(head.links.filter((link) => link.rel === "alternate").map((link) => link.hrefLang)).toStrictEqual(["de", "en", "x-default"]);
            }
        }
    });

    it("leaves out noindex on every topic page and both indexes when on", () => {
        for (const locale of LOCALES) {
            const heads = [topicIndexHead({ i18n: i18nOf[locale], indexed: true, locale }), ...TOPIC_IDS.map((id) => topicHead({ i18n: i18nOf[locale], id, indexed: true, locale }))];

            for (const head of heads) {
                expect(robots(head)).toBeUndefined();
            }
        }
    });

    it("is read by the four routes from the root match, so a page and the sitemap agree", () => {
        for (const file of ["en.checks.$slug.tsx", "en.checks.index.tsx", "pruefen.$slug.tsx", "pruefen.index.tsx"]) {
            const route = readFileSync(new URL(`../../src/routes/${file}`, import.meta.url), "utf8");

            expect(route).toContain("indexed: siteFlagsOfMatches(matches).topicPagesIndexed");
        }
    });
});

describe("the head of every page", () => {
    const heads = LOCALES.flatMap((locale) => TOPIC_IDS.map((id) => ({ head: topicHead({ i18n: i18nOf[locale], id, locale }), id, locale })));
    const get = (head: { meta: Array<Record<string, string>> }, key: "name" | "property", value: string): string | undefined => head.meta.find((entry) => entry[key] === value)?.["content"];

    it("has a canonical link at the page's own address", () => {
        for (const { head, id, locale } of heads) {
            expect(head.links).toContainEqual({ href: `${SITE_URL}${topicPath(locale, id)}`, rel: "canonical" });
        }
    });

    it("names German, English and x-default, on the German address for x-default and each language at its own", () => {
        for (const { head, id } of heads) {
            const alternates = head.links.filter((link) => link.rel === "alternate");

            expect(alternates).toStrictEqual([
                { href: `${SITE_URL}${topicPath("de", id)}`, hrefLang: "de", rel: "alternate" },
                { href: `${SITE_URL}${topicPath("en", id)}`, hrefLang: "en", rel: "alternate" },
                { href: `${SITE_URL}${topicPath("de", id)}`, hrefLang: "x-default", rel: "alternate" },
            ]);
        }
    });

    it("gives the index both languages and x-default too", () => {
        for (const locale of LOCALES) {
            const head = topicIndexHead({ i18n: i18nOf[locale], locale });

            expect(head.links).toContainEqual({ href: `${SITE_URL}${topicPath(locale)}`, rel: "canonical" });
            expect(head.links.filter((link) => link.rel === "alternate").map((link) => link.hrefLang)).toStrictEqual(["de", "en", "x-default"]);
            expect(get(head, "property", "og:locale")).toBe(locale === "en" ? "en_US" : "de_DE");
        }
    });

    it("has a title and a description of its own subject, different from the free check's and from each other", () => {
        for (const locale of LOCALES) {
            const own = heads.filter((entry) => entry.locale === locale);
            const titles = own.map(({ head }) => head.meta.find((entry) => "title" in entry)?.["title"]);
            const descriptions = own.map(({ head }) => get(head, "name", "description"));

            expect(new Set(titles).size).toBe(own.length);
            expect(new Set(descriptions).size).toBe(own.length);

            for (const title of titles) {
                expect(title).toMatch(/ \| Lanthari$/u);
                expect(title).not.toContain("Website kostenlos prüfen");
            }

            for (const description of descriptions) {
                expect(description?.length).toBeGreaterThan(60);
                expect(description?.length).toBeLessThan(200);
            }
        }
    });

    it("carries a FAQPage that parses, with the questions of the page", () => {
        for (const { head, id, locale } of heads) {
            expect(head.scripts).toHaveLength(1);

            const data = JSON.parse(head.scripts[0]?.children ?? "") as { "@type": string; mainEntity: Array<{ acceptedAnswer: { text: string }; name: string }> };

            expect(data["@type"]).toBe("FAQPage");
            expect(head.scripts[0]?.type).toBe("application/ld+json");
            expect(data.mainEntity.map((entry) => entry.name)).toStrictEqual(TOPICS[id].faq({ coverage: { automated: 24, baselineAutomated: 23, baselineTotal: 50, total: 55 } }).map((item) => i18nOf[locale]._(item.question)));

            for (const entry of data.mainEntity) {
                expect(entry.acceptedAnswer.text.length).toBeGreaterThan(40);
            }
        }
    });

    it("takes the FAQ numbers from the context it is given", () => {
        const answer = (automated: number): string =>
            JSON.stringify(topicFaqJsonLd(german, "accessibility", { coverage: { automated, baselineAutomated: 5, baselineTotal: 6, total: 77 } }));

        expect(answer(31)).toContain("31 von 77");
        expect(answer(32)).toContain("32 von 77");
        expect(answer(32)).not.toContain("31 von 77");
    });
});

describe("the substance of the pages", () => {
    it("shares no paragraph, question or answer between two topics, so no page is another one with a keyword swapped", () => {
        const context = { coverage: { automated: 1, baselineAutomated: 1, baselineTotal: 2, total: 3 } };
        const ids = TOPIC_LIST.flatMap((topic) => [
            ...topic.looksAt,
            ...topic.reportShows,
            ...topic.notDone,
            ...topic.facts(context),
            ...topic.faq(context).flatMap((item) => [item.question, ...item.answer]),
        ].map((descriptor) => descriptor.id));

        expect(new Set(ids).size).toBe(ids.length);
    });

    it("gives every topic its own questions, rules and related pages, and none points at itself", () => {
        for (const topic of TOPIC_LIST) {
            expect(topic.faq({ coverage: { automated: 1, baselineAutomated: 1, baselineTotal: 2, total: 3 } }).length).toBeGreaterThanOrEqual(5);
            expect(topic.related).not.toContain(topic.id);
            expect(topic.related.length).toBeGreaterThanOrEqual(2);
            expect(topic.posts.length).toBeGreaterThanOrEqual(1);
        }
    });
});
