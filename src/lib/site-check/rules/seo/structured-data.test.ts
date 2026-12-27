/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import productSchemaMissing from "@/lib/site-check/rules/seo/product-schema-missing";
import structuredDataIncomplete from "@/lib/site-check/rules/seo/structured-data-incomplete";
import structuredDataInvalid from "@/lib/site-check/rules/seo/structured-data-invalid";
import structuredDataOk from "@/lib/site-check/rules/seo/structured-data-ok";
import { runRules } from "@/lib/site-check/rules/run-rules";

const ld = (json: string): string => goodHtml(`<script type="application/ld+json">${json}</script>`);

const PRODUCT = '{"@context":"https://schema.org","@type":"Product","name":"P","offers":{"@type":"Offer","price":"1","priceCurrency":"EUR"}}';

describe("seo-structured-data-invalid", () => {
    it("reports a page with a broken block or an entry without a type, once for each page", () => {
        const findings = runRules([structuredDataInvalid], scan([pageAt("/", ld("{oops")), pageAt("/a", ld('{"name":"x"}')), pageAt("/b", ld(PRODUCT))]));

        expect(findings.map((finding) => finding.page)).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/a`]);
        expect(findings[0]?.values).toMatchObject({ blocks: 1, untyped: 0 });
        expect(findings[1]?.values).toMatchObject({ blocks: 0, untyped: 1 });
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(structuredDataInvalid, [{ blocks: 1, untyped: 1, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("seo-structured-data-incomplete", () => {
    const run = (...pages: ReturnType<typeof pageAt>[]) => runRules([structuredDataIncomplete], scan(pages));

    it("reports a product without a name or a rating, review or offer as medium, listing what is missing", () => {
        const [finding] = run(pageAt("/", ld('{"@type":"Product"}')));

        expect(finding).toMatchObject({ page: `${ORIGIN}/`, severity: "medium", values: { missing: "Product: name, review/aggregateRating/offers" } });
    });

    it("reports an offer inside a product that has no price, and accepts a price in a price specification", () => {
        expect(run(pageAt("/", ld('{"@type":"Product","name":"P","offers":{"@type":"Offer","priceCurrency":"EUR"}}')))[0]?.values.missing).toBe(
            "Offer: price/priceSpecification.price",
        );
        expect(run(pageAt("/", ld('{"@type":"Product","name":"P","offers":{"@type":"Offer","priceSpecification":{"price":"1"}}}')))).toStrictEqual([]);
    });

    it("does not judge a typed entry that only points to a node by its id", () => {
        expect(
            run(pageAt("/", ld('{"@graph":[{"@type":"Product","@id":"#p"},{"@type":"Product","name":"P","offers":{"@type":"Offer","@id":"#o"}}]}'))),
        ).toStrictEqual([]);
        expect(run(pageAt("/", ld('{"@type":"Product","@id":"#p"}')))).toStrictEqual([]);
    });

    it("does not judge an offer that stands alone", () => {
        expect(run(pageAt("/", ld('{"@type":"Offer"}')))).toStrictEqual([]);
    });

    it("reports a local business without an address as low, with its subtypes", () => {
        const [finding] = run(pageAt("/", ld('{"@type":"Restaurant","name":"R"}')));

        expect(finding).toMatchObject({ severity: "low", values: { missing: "Restaurant: address" } });
    });

    it("takes the higher severity when a page has both", () => {
        const [finding] = run(pageAt("/", ld('{"@graph":[{"@type":"LocalBusiness","name":"R"},{"@type":"Product","name":"P"}]}')));

        expect(finding?.severity).toBe("medium");
        expect(finding?.values.missing).toBe("Product: review/aggregateRating/offers | LocalBusiness: address");
    });

    it("asks for the site name and address of the website on the start page only", () => {
        expect(run(pageAt("/", ld('{"@type":"WebSite","name":"W"}')))[0]?.values.missing).toBe("WebSite: url");
        expect(run(pageAt("/", ld("{}")), pageAt("/a", ld('{"@type":"WebSite","name":"W"}')))).toStrictEqual([]);
    });

    it("judges a breadcrumb by its items: two at least, a position and a name each, an item on all but the last", () => {
        const good =
            '{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"A","item":"https://x.test/"},{"@type":"ListItem","position":2,"name":"B"}]}';

        expect(run(pageAt("/", ld(good)))).toStrictEqual([]);
        expect(run(pageAt("/", ld('{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"A"}]}')))[0]?.values.missing).toBe(
            "BreadcrumbList: itemListElement (2+)",
        );
        expect(
            run(pageAt("/", ld('{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","name":"A"},{"@type":"ListItem","position":2}]}')))[0]?.values
                .missing,
        ).toBe("BreadcrumbList: itemListElement.position, itemListElement.item, itemListElement.name");
    });

    it("judges Microdata the same way", () => {
        const html = '<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">P</span></div>';

        expect(run(pageAt("/", goodHtml("", html)))[0]?.values.missing).toBe("Product: review/aggregateRating/offers");
    });

    it("does not judge Microdata that could not be followed", () => {
        expect(run(pageAt("/", '<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">P'))).toStrictEqual([]);
    });

    it("stays silent for types without required properties, types it does not know, and pages without structured data", () => {
        expect(
            run(
                pageAt("/", ld('{"@type":"Organization"}')),
                pageAt("/a", ld('{"@type":"Article"}')),
                pageAt("/b", ld('{"@type":"Unknown"}')),
                pageAt("/c", goodHtml()),
            ),
        ).toStrictEqual([]);
    });

    it("keeps the same anchor for a page whatever else was read", () => {
        const one = run(pageAt("/a", ld('{"@type":"Product"}')));
        const two = run(pageAt("/a", ld('{"@type":"Product"}')), pageAt("/b", ld(PRODUCT)));

        expect(two.find((finding) => finding.page === `${ORIGIN}/a`)?.values).toStrictEqual(one[0]?.values);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(structuredDataIncomplete, [{ missing: "Product: name", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("seo-structured-data-ok", () => {
    const run = (...pages: ReturnType<typeof pageAt>[]) => runRules([structuredDataOk], scan(pages));

    it("reports ok when the pages every check reads carry known types and nothing is missing", () => {
        const [finding] = run(pageAt("/", ld(PRODUCT)), pageAt("/a", goodHtml()));

        expect(finding).toMatchObject({ severity: "ok", state: "ok", values: { types: "Product" } });
    });

    it("stays silent when a fixed page is faulty or incomplete, or no known type is present", () => {
        expect(run(pageAt("/", ld(PRODUCT)), pageAt("/a", ld("{oops")))).toStrictEqual([]);
        expect(run(pageAt("/", ld('{"@type":"Product"}')))).toStrictEqual([]);
        expect(run(pageAt("/", goodHtml()))).toStrictEqual([]);
        expect(run(pageAt("/", ld('{"@type":"WebPage"}')))).toStrictEqual([]);
    });

    it("does not change with the sample pages a check picked", () => {
        const sample = pageAt("/s", ld("{oops"), { role: "sample" });

        expect(run(pageAt("/", ld(PRODUCT)), sample)).toStrictEqual(run(pageAt("/", ld(PRODUCT))));
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(structuredDataOk, [{ types: "Product" }])).toStrictEqual([]);
    });
});

describe("seo-product-schema-missing", () => {
    const SHOP = '<a href="/warenkorb">Warenkorb</a><button>In den Warenkorb</button><p>Preis 19,90 €</p>';
    const run = (...pages: ReturnType<typeof pageAt>[]) => runRules([productSchemaMissing], scan(pages));

    it("reports a product page of a shop that has no Product data, once for each page", () => {
        const findings = run(
            pageAt("/", goodHtml("", SHOP)),
            pageAt("/p1", goodHtml("", SHOP)),
            pageAt("/p2", ld(PRODUCT).split("</body>").join(`${SHOP}</body>`)),
        );

        expect(findings.map((finding) => finding.page)).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/p1`]);
    });

    it("says nothing for a site that is not a shop", () => {
        expect(run(pageAt("/", goodHtml("", "<p>Wir beraten Sie.</p>")))).toStrictEqual([]);
    });

    it("does not call a site a shop because of a sample page", () => {
        expect(run(pageAt("/", goodHtml("", "<p>Hallo</p>")), pageAt("/s", goodHtml("", SHOP), { role: "sample" }))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(productSchemaMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
