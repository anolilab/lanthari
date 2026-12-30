/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import { html, shop } from "@/lib/site-check/rules/shop/fixtures";
import shopRules from "@/lib/site-check/rules/shop/registry";
import articleTargetTester from "@/lib/site-check/shop/article";
import { resolveLegalPages } from "@/lib/site-check/shop/site";
import type { Finding } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** A post of a shop's blog about the withdrawal button, as the shop's own page would carry it: header, article markup, the shop's footer. */
const ARTICLE_BODY = `<header><a href="/">Start</a></header><article><h1>Der Widerrufsbutton im Onlineshop: Was § 356a BGB verlangt</h1>
<p>Seit dem 19. Juni 2026 müssen Händler Verbrauchern einen Widerrufsbutton anbieten. Wir erklären, wie die Beschriftung „Vertrag widerrufen“ aussehen kann.</p>
<a href="/widerrufsbutton-pflicht">Mehr zum Thema</a></article><footer><a href="/impressum">Impressum</a></footer>`;

const ARTICLE_LINK = '<a href="/blog/widerrufsbutton-pflicht">Der Widerrufsbutton im Onlineshop: Was § 356a BGB verlangt</a>';

const byRule = (findings: Finding[], id: string): Finding[] => findings.filter((finding) => finding.ruleId === id);

/** The withdrawal function rules on a shop whose footer has no function link, only a link to an article. */
const results = (options: Parameters<typeof shop>[0]) => {
    const findings = runRules(shopRules, shop({ functionLink: false, ...options }));

    return {
        label: byRule(findings, "shop-withdrawal-function-label-question"),
        missing: byRule(findings, "shop-withdrawal-function-missing"),
    };
};

describe("an article about the withdrawal button", () => {
    it("is not the withdrawal function when it sits at a blog path: the function is reported as missing and no label is asked about", () => {
        const { label, missing } = results({ footerExtra: ARTICLE_LINK });

        expect(missing).toHaveLength(1);
        expect(label).toStrictEqual([]);
    });

    it("is not the withdrawal function when its address says nothing but the page is marked up as an article", () => {
        const marked = html("Widerrufsbutton", ARTICLE_BODY).replace("<head>", '<head><meta property="og:type" content="article">');
        const { label, missing } = results({
            extraPages: [pageAt("/widerrufsbutton-pflicht", marked)],
            footerExtra: '<a href="/widerrufsbutton-pflicht">Der Widerrufsbutton im Onlineshop: Was § 356a BGB verlangt</a>',
        });

        expect(missing).toHaveLength(1);
        expect(label).toStrictEqual([]);
    });

    it("is not the withdrawal function when the page is marked up as an article by structured data", () => {
        const body = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"BlogPosting","headline":"Widerrufsbutton"}</script>${ARTICLE_BODY}`;
        const { label, missing } = results({
            extraPages: [pageAt("/widerrufsbutton-pflicht", html("Widerrufsbutton", body))],
            footerExtra: '<a href="/widerrufsbutton-pflicht">Widerrufsbutton: Was Händler jetzt tun müssen</a>',
        });

        expect(missing).toHaveLength(1);
        expect(label).toStrictEqual([]);
    });

    it("does not hide the real function: a shop with the link Vertrag widerrufen and the same article in its footer has the function", () => {
        const { label, missing } = results({ footerExtra: ARTICLE_LINK, functionLink: "Vertrag widerrufen" });

        expect(missing).toStrictEqual([]);
        expect(label).toStrictEqual([]);
    });

    it("still asks about the label of a real link on a path that is no article", () => {
        const { label, missing } = results({ functionLink: "Jetzt widerrufen" });

        expect(missing).toStrictEqual([]);
        expect(label).toHaveLength(1);
    });

    it("is not taken for the withdrawal information: the page under /widerruf is, the article about the policy is not", () => {
        const links =
            '<a href="/blog/widerrufsbelehrung-2026">Widerrufsbelehrung 2026: Was Händler wissen müssen</a><a href="/widerruf">Widerrufsbelehrung</a>';
        const legal = resolveLegalPages(shop({ footerExtra: links, withdrawalLink: false }).http);

        expect(legal.find((entry) => entry.kind === "withdrawal")?.url).toBe("https://example.test/widerruf");
    });

    it("leaves a shop without any withdrawal information as it is when only the article links to the subject", () => {
        const legal = resolveLegalPages(
            shop({ footerExtra: '<a href="/blog/widerrufsbelehrung-2026">Widerrufsbelehrung 2026</a>', withdrawal: false, withdrawalLink: false }).http,
        );

        expect(legal.find((entry) => entry.kind === "withdrawal")).toBeUndefined();
    });
});

describe("the test for an address that leads to an article", () => {
    it("knows article paths in German and English and leaves shop paths alone", () => {
        const isArticle = articleTargetTester({ origin: "https://example.test", pages: [] });
        const from = "https://example.test/";

        for (const href of ["/blog/x", "/ratgeber/widerruf", "/magazin/a", "/news/2026/x", "/aktuelles/y", "/de/wissen/z", "https://example.test/articles/q"]) {
            expect(isArticle(href, from), href).toBe(true);
        }

        for (const href of ["/widerruf", "/konto/widerruf", "/agb", "/produkte/blogger-set", "/kasse", "mailto:a@example.test"]) {
            expect(isArticle(href, from), href).toBe(false);
        }
    });
});
