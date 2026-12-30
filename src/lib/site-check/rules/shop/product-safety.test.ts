/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import { html, nonShop, shop } from "@/lib/site-check/rules/shop/fixtures";
import productSafetyQuestion from "@/lib/site-check/rules/shop/product-safety-question";
import { runRules } from "@/lib/site-check/rules/run-rules";
import type { ShopScan } from "@/lib/site-check/shop/types";

const run = (scan: ShopScan, context?: ReturnType<typeof areaContext>) => runRules([productSafetyQuestion], scan, context);

const OTHER_PRODUCT = (body: string, footer = "") =>
    pageAt("/produkt/tee", html("Tee", `<h1>Tee 100 g</h1><p>8,90 €</p>${body}<button type="submit">In den Warenkorb</button><footer>${footer}</footer>`), {
        role: "sample",
    });

describe("shop-product-safety-question", () => {
    it("asks a shop that ships goods and shows no word for the manufacturer, with the counts and the page", () => {
        expect(run(shop({ product: { manufacturer: false } }))).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { count: 1, url: "https://example.test/produkt/kaffee", withManufacturer: 0, withSafety: 0 },
            },
        ]);
    });

    it("still asks when every product page shows a word for the manufacturer and for safety, and gives the counts", () => {
        expect(run(shop())).toMatchObject([{ state: "owner-question", values: { count: 1, withManufacturer: 1, withSafety: 1 } }]);
    });

    it("asks when a page names a manufacturer and nothing else: a word is no complete information", () => {
        const input = shop({ product: { manufacturer: false }, extraPages: [OTHER_PRODUCT("<p>Hersteller: Nike</p>")] });

        expect(run(input)).toMatchObject([{ state: "owner-question", values: { count: 2, withManufacturer: 1, withSafety: 0 } }]);
    });

    it("counts a safety word in a footer link too, and asks all the same", () => {
        const input = shop({ product: { manufacturer: false }, extraPages: [OTHER_PRODUCT("", '<a href="/sicherheit">Produktsicherheit</a>')] });

        expect(run(input)).toMatchObject([{ state: "owner-question", values: { count: 2, withManufacturer: 0, withSafety: 1 } }]);
    });

    it("names the page without a word for the manufacturer, and the first product page when every page has one", () => {
        const input = shop({ extraPages: [OTHER_PRODUCT("<p>Verantwortliche Person in der EU: Beispiel Handel GmbH</p>")] });

        expect(run(input)).toMatchObject([{ values: { count: 2, url: "https://example.test/produkt/kaffee", withManufacturer: 2 } }]);
        expect(run(shop({ product: { manufacturer: false }, extraPages: [OTHER_PRODUCT("<p>Hersteller: Nike</p>")] }))).toMatchObject([
            { values: { url: "https://example.test/produkt/kaffee" } },
        ]);
    });

    it("does not count a word that only starts with the manufacturer's", () => {
        const input = shop({ product: { manufacturer: false }, extraPages: [OTHER_PRODUCT("<p>Herstellergarantie 2 Jahre</p>")] });

        expect(run(input)).toMatchObject([{ values: { count: 2, withManufacturer: 0 } }]);
    });

    it.each([
        "Verantwortliche Person in der EU: Beispiel Handel GmbH",
        "Hinweise nach GPSR",
        "Inverkehrbringer: Beispiel Handel GmbH",
        "Manufacturer: Example Trading Ltd",
        "EU Responsible: Beispiel Handel GmbH",
        "Responsible person in the EU: Beispiel Handel GmbH",
    ])("takes %s as a word for the manufacturer or the responsible person", (text) => {
        expect(run(shop({ product: { manufacturer: false }, extraPages: [OTHER_PRODUCT(`<p>${text}</p>`)] }))).toMatchObject([
            { values: { count: 2, withManufacturer: 1 } },
        ]);
    });

    it.each(["Sicherheitshinweis: Heiß servieren", "Warnhinweise beachten", "Safety information: keep dry", "Warning: hot", "Product safety notes"])(
        "takes %s as a word for warnings or safety information",
        (text) => {
            expect(run(shop({ product: { manufacturer: false }, extraPages: [OTHER_PRODUCT(`<p>${text}</p>`)] }))).toMatchObject([
                { values: { count: 2, withSafety: 1 } },
            ]);
        },
    );

    it("does not apply to a site that is no shop, to a shop for businesses only, or when the owner says no goods are shipped", () => {
        expect(run(nonShop())).toMatchObject([{ state: "not-applicable", values: { reason: "no-shop" } }]);
        expect(run(shop({ answers: { audience: "businesses" } }))).toMatchObject([{ state: "not-applicable", values: { reason: "owner-answer" } }]);
        expect(run(shop({ answers: { physicalGoods: "no" } }))).toMatchObject([{ state: "not-applicable", values: { reason: "owner-answer" } }]);
    });

    it("is not tested, not clean, when no product page was read", () => {
        expect(run(shop({ product: false }))).toMatchObject([{ state: "not-tested", values: { reason: "no-product-page" } }]);
    });

    it("is not tested when the start page could not be read", () => {
        expect(run(shop({ startPage: { body: "", status: 503 } }))).toMatchObject([{ state: "not-tested" }]);
    });

    it("does not read a product page that did not answer with 200", () => {
        const input = shop({
            product: false,
            extraPages: [pageAt("/produkt/tee", html("Tee", "<h1>Tee</h1><p>8,90 €</p><button>In den Warenkorb</button>"), { role: "sample", status: 404 })],
        });

        expect(run(input)).toMatchObject([{ state: "not-tested", values: { reason: "no-product-page" } }]);
    });

    it("runs for an Austrian site and a German one", () => {
        for (const area of ["at", "de"] as const) {
            expect(run(shop(), areaContext({ area })), area).toMatchObject([{ state: "owner-question" }]);
        }
    });

    it("is not run for a Swiss site, also when the owner says the site is offered in the EU: the EU target switches on the GDPR rules only", () => {
        for (const context of [areaContext({ area: "ch" }), areaContext({ area: "ch", areaRules: ["ch"], euTarget: true })]) {
            expect(run(shop(), context)).toMatchObject([{ state: "not-applicable", values: { area: "ch", reason: "law-elsewhere" } }]);
        }
    });

    it("quotes the Regulation, lists what Art. 19 asks for, puts no verdict in the question, and says what the search cannot see", () => {
        const { de, en } = productSafetyQuestion.messages;

        expect(productSafetyQuestion.basis.map((entry) => entry.reference)).toStrictEqual(["Verordnung (EU) 2023/988 Art. 19"]);
        expect(de.observation).toContain("Art. 19 der Verordnung (EU) 2023/988");
        expect(de.observation).toContain("13. Dezember 2024");
        expect(de.observation).toContain("eingetragenen Handelsnamen oder eingetragene Handelsmarke des Herstellers mit Postanschrift und E-Mail-Adresse");
        expect(de.observation).toContain("verantwortlichen Person in der Union");
        expect(de.observation).toContain("Angaben zur Identifizierung des Produkts");
        expect(de.observation).toContain("Warnhinweise oder Sicherheitsinformationen");
        expect(de.observation).toContain("auch in Navigation und Fußzeile");
        expect(de.observation).toContain("nicht, dass die Angaben im Angebot stehen, vollständig oder richtig sind");
        expect(en.observation).toContain("registered trade name or registered trademark of the manufacturer with postal address and e-mail address");
        expect(en.observation).toContain("responsible person in the Union");
        expect(en.observation).toContain("has applied since 13 December 2024");
        expect(en.observation).toContain("navigation and footer included");
        expect(`${de.observation} ${en.observation}`).not.toMatch(/violat|rechtswidrig|Verstoß|Bußgeld/i);
    });
});
