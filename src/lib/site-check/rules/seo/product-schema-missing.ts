import type { HttpScan } from "@/lib/site-check/http-types";
import { checkPages, isFixedPage } from "@/lib/site-check/scan/scan";
import { allNodes } from "@/lib/site-check/scan/structured-data";
import { detect, isProductView, shopSiteOf } from "@/lib/site-check/shop/site";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A page of a shop offers a product (the shop rules' own test: an add-to-cart control, or product data) and carries no `Product`
 * structured data, so it cannot show a price or availability in search results. One result for each page. Only a site that the
 * pages every check reads show to be a shop is judged, so the answer does not change with the sample pages a check picked.
 */

const GUIDANCE_URL = "https://developers.google.com/search/docs/appearance/structured-data/product-snippet";

const productSchemaMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-06",
            reference: "Search Central, product snippets",
            referenceDe: "Google Search Central, Produkt-Snippets",
            url: GUIDANCE_URL,
        },
    ],
    evaluate: (scan) => {
        const site = shopSiteOf(scan);

        if (!detect(site.views.filter((view) => isFixedPage(view.page))).isShop) {
            return [];
        }

        const products = new Set(site.views.filter((view) => isProductView(view)).map((view) => view.page));

        return checkPages(scan, (page, parsed) =>
            products.has(page) && allNodes(parsed.structuredData).every((node) => !node.types.includes("Product")) ? { url: page.finalUrl } : undefined,
        );
    },
    fix: {
        change: {
            de: "Auf der Produktseite strukturierte Daten vom Typ `Product` mit `name` und `offers` (mit `price` und `priceCurrency`) ergänzen, am besten als JSON-LD. Die Angaben müssen mit dem sichtbaren Preis und Namen übereinstimmen.",
            en: "On the product page, add structured data of the type `Product` with `name` and `offers` (with `price` and `priceCurrency`), preferably as JSON-LD. The details must match the visible name and price.",
        },
        examples: [
            {
                code: '{"@context":"https://schema.org","@type":"Product","name":"Example","offers":{"@type":"Offer","price":"19.90","priceCurrency":"EUR"}}',
                language: "json",
            },
        ],
        location: "html",
        verify: {
            de: "Der Quelltext der Produktseite enthält einen JSON-LD-Block mit dem Typ `Product`, dessen Angaben dem sichtbaren Text entsprechen.",
            en: "The product page's source contains a JSON-LD block of the type `Product` whose details match the visible text.",
        },
    },
    group: "seo",
    id: "seo-product-schema-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Die Seite `{url}` bietet nach der Erkennung der Prüfung ein Produkt an, enthält aber keine strukturierten Daten vom Typ `Product`.",
            recommendation:
                "Strukturierte Daten zum Produkt ergänzen, damit Preis und Verfügbarkeit in Suchergebnissen erscheinen können. Ob die Seite ein Produkt anbietet, erkennt die Prüfung nur näherungsweise.",
            title: "Eine Produktseite hat keine strukturierten Produktdaten",
        },
        en: {
            observation: "The page `{url}` offers a product by the check's detection but carries no structured data of the type `Product`.",
            recommendation:
                "Add structured data about the product so that price and availability can appear in search results. The check recognises a product page only approximately.",
            title: "A product page has no structured product data",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-structured-data",
};

export default productSchemaMissing;
