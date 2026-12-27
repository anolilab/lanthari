/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { html, shop } from "@/lib/site-check/rules/shop/fixtures";
import { MAX_EXTRA_PAGES, MAX_PRODUCT_PAGES, shopPageTargets } from "@/lib/site-check/shop/targets";

const start = (links: string, footer = "") => pageAt("/", html("Shop", `<main>${links}</main><footer>${footer}</footer>`));

describe("shopPageTargets", () => {
    it("names the legal pages that were linked and not read, and nothing that was read", () => {
        const targets = shopPageTargets(
            scan([start("", '<a href="/widerruf">Widerrufsbelehrung</a><a href="/agb">AGB</a><a href="/versand">Versand</a>'), pageAt("/agb", "<p>x</p>")]),
        );

        expect(targets).toStrictEqual(["https://example.test/widerruf", "https://example.test/versand"]);
    });

    it("names a few product pages, each once, in the order they are linked", () => {
        const links = ["a", "b", "c", "d", "e"].map((slug) => `<a href="/produkt/${slug}">${slug}</a><a href="/produkt/${slug}#reviews">${slug}</a>`).join("");

        expect(shopPageTargets(scan([start(links)]))).toStrictEqual(["a", "b", "c"].map((slug) => `https://example.test/produkt/${slug}`));
        expect(MAX_PRODUCT_PAGES).toBe(3);
    });

    it("never names a link that changes state, a page of another site, or a page the scan already has", () => {
        const links = [
            '<a href="/produkt/x?add-to-cart=5">In den Warenkorb</a>',
            '<a href="/cart/add/3">x</a>',
            '<a href="/produkt/y?action=remove">x</a>',
            '<a href="/produkt/logout">x</a>',
            '<a href="https://other.test/produkt/z">x</a>',
            '<a href="/produkt/known">known</a>',
            '<a href="mailto:a@example.test">mail</a>',
            '<a href="/produkt/ok">ok</a>',
        ].join("");

        expect(shopPageTargets(scan([start(links), pageAt("/produkt/known", "<p>x</p>")]))).toStrictEqual(["https://example.test/produkt/ok"]);
    });

    it("stays within the cap in all", () => {
        expect(MAX_EXTRA_PAGES).toBeGreaterThanOrEqual(6);
        expect(shopPageTargets(shop().http).length).toBeLessThanOrEqual(MAX_EXTRA_PAGES);
    });

    it("names nothing for a scan whose start page links to nothing", () => {
        expect(shopPageTargets(scan([start("")]))).toStrictEqual([]);
        expect(shopPageTargets(scan([]))).toStrictEqual([]);
    });
});
