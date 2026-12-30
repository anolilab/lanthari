import { describe, expect, it } from "vitest";

import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { html, nonShop, shop } from "@/lib/site-check/rules/shop/fixtures";
import { detect, readableStart, resolveLegalPages, shopSiteOf, viewOf } from "@/lib/site-check/shop/site";

const FOOTER = (links: string): string => `<footer>${links}</footer>`;

const detection = (body: string) => detect([viewOf(pageAt("/", html("Seite", body)))]);

describe("shop detection", () => {
    it("recognises a shop by its cart link, add-to-cart button and prices", () => {
        const result = shopSiteOf(shop().http).detection;

        expect(result.isShop).toBe(true);
        expect(result.signals).toStrictEqual(expect.arrayContaining(["cart-link", "add-to-cart", "price"]));
        expect(result.subscription).toStrictEqual({ url: "https://example.test/", word: "abo" });
    });

    it("does not take prices alone for a shop", () => {
        const result = shopSiteOf(nonShop().http).detection;

        expect(result).toMatchObject({ isShop: false, signals: ["price"], subscription: undefined });
    });

    it("needs a second signal when there is no price: a cart link alone is not enough", () => {
        expect(detection('<a href="/warenkorb">Warenkorb</a>').isShop).toBe(false);
        expect(detection('<a href="/warenkorb">Warenkorb</a><button>In den Warenkorb</button>').isShop).toBe(true);
    });

    it("recognises a shop system in the source and product data with an offer", () => {
        expect(detection('<link rel="stylesheet" href="/wp-content/plugins/woocommerce/a.css"><p>9,90 €</p>').isShop).toBe(true);
        expect(
            detection('<script type="application/ld+json">{"@type":"Product","name":"x","offers":{"@type":"Offer","price":"9.90"}}</script><p>9,90 €</p>')
                .isShop,
        ).toBe(true);
    });

    it("does not take the word Kasse in a sentence for a cart", () => {
        expect(detection("<p>Die Krankenkasse zahlt 120,00 € dazu.</p>").isShop).toBe(false);
    });
});

describe("legal pages", () => {
    it("matches a page behind a redirect by the address that was linked", () => {
        const moved = pageAt("/neu", "<h1>AGB</h1>", { url: "https://example.test/agb" });
        const legal = resolveLegalPages(scan([pageAt("/", FOOTER('<a href="/agb">AGB</a>')), moved]));

        expect(legal[0]).toMatchObject({ kind: "terms", page: moved });
    });

    it("does not take the withdrawal function for the withdrawal information", () => {
        const both = resolveLegalPages(
            scan([pageAt("/", FOOTER('<a href="/konto/widerruf">Vertrag widerrufen</a><a href="/widerruf">Widerrufsbelehrung</a>'))]),
        );
        const onlyFunction = resolveLegalPages(scan([pageAt("/", FOOTER('<a href="/konto/widerruf">Vertrag widerrufen</a>'))]));

        expect(both.find((legal) => legal.kind === "withdrawal")?.url).toBe("https://example.test/widerruf");
        expect(onlyFunction.find((legal) => legal.kind === "withdrawal")).toBeUndefined();
    });

    it("does not take a link that withdraws consent for the withdrawal information", () => {
        const both = resolveLegalPages(scan([pageAt("/", FOOTER('<a href="/c">Einwilligung widerrufen</a><a href="/widerruf">Widerrufsbelehrung</a>'))]));
        const only = resolveLegalPages(scan([pageAt("/", FOOTER('<a href="/c">Cookie-Einwilligung widerrufen</a>'))]));

        expect(both.find((legal) => legal.kind === "withdrawal")?.url).toBe("https://example.test/widerruf");
        expect(only.find((legal) => legal.kind === "withdrawal")).toBeUndefined();
    });

    it("keeps an ambiguous link such as Widerruf, which may lead to the information", () => {
        const legal = resolveLegalPages(scan([pageAt("/", FOOTER('<a href="/widerruf">Widerruf</a>'))]));

        expect(legal.find((entry) => entry.kind === "withdrawal")?.url).toBe("https://example.test/widerruf");
    });
});

describe("the start page", () => {
    it("is readable when it answered with a whole HTML page, and not when it was cut or failed", () => {
        expect(readableStart(shop().http)).toBeDefined();
        expect(readableStart(scan([pageAt("/", "<p>x</p>", { truncated: true })]))).toBeUndefined();
        expect(readableStart(scan([pageAt("/", "", { status: 500 })]))).toBeUndefined();
        expect(readableStart(scan([]))).toBeUndefined();
    });
});

describe("the legal pages of a shop", () => {
    const INFORMATION = "Widerrufsbelehrung. Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen. ".repeat(8);
    const start = pageAt("/", '<footer><a href="/widerrufsbelehrung/">Widerrufsbelehrung</a><a href="/versand">Versand</a></footer>');

    it("are read although the scan loads them apart, and not counted twice", () => {
        const withdrawal = pageAt("/widerrufsbelehrung/", `<main>${INFORMATION}</main>`, { role: "legal" });
        const shipping = pageAt("/versand", "<main>kurz</main>", { role: "legal" });
        const site = shopSiteOf(scan([start, withdrawal, shipping]));

        // The page with a few words shows its text with a script: nothing is read from it.
        expect(site.legalViews.map((view) => view.page.finalUrl)).toStrictEqual(["https://example.test/widerrufsbelehrung/"]);
        expect(site.views.map((view) => view.page.finalUrl)).toStrictEqual(["https://example.test/"]);
    });

    it("stay the shop's own when the site system marks every page as an article", () => {
        const marked = pageAt("/widerrufsbelehrung/", `<head><meta property="og:type" content="article"></head><main>${INFORMATION}</main>`, { role: "legal" });

        expect(shopSiteOf(scan([start, marked])).legal.get("withdrawal")?.url).toBe("https://example.test/widerrufsbelehrung/");
    });
});
