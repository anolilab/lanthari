/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it, vi } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { formatMessage } from "@/lib/site-check/message";
import { anchorOf } from "@/lib/site-check/report/anchor";
import { notRunReason } from "@/lib/site-check/report/not-run";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import batteryInformationQuestion from "@/lib/site-check/rules/shop/battery-information-question";
import energyLabelQuestion from "@/lib/site-check/rules/shop/energy-label-question";
import { html, nonShop, shop } from "@/lib/site-check/rules/shop/fixtures";
import shopRules from "@/lib/site-check/rules/shop/registry";
import textileFibreQuestion from "@/lib/site-check/rules/shop/textile-fibre-question";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { energyProducts, productViews, textileProducts, batteryProducts } from "@/lib/site-check/shop/labelling";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

const run = (rule: RuleDefinition<ShopScan>, scan: ShopScan, context?: ReturnType<typeof areaContext>) => runRules([rule], scan, context);

/** A product page with a heading and a body, an add-to-cart control and a footer. */
const productAt = (path: string, title: string, body = "", footer = "") =>
    pageAt(
        path,
        html(
            title,
            `<header><nav><a href="/">Start</a></nav></header><main><h1>${title}</h1><p>199,00 €</p>${body}<button type="submit">In den Warenkorb</button></main><footer>${footer}</footer>`,
        ),
        {
            role: "sample",
        },
    );

const withProduct = (title: string, body = "", footer = "", path = "/produkt/artikel"): ShopScan =>
    shop({ product: false, extraPages: [productAt(path, title, body, footer)] });

describe("shop-energy-label-question", () => {
    it("asks when a product page names a product of a group with an energy label, and counts the pages with a word for the label", () => {
        expect(run(energyLabelQuestion, withProduct("Fernseher OLED 55 Zoll"))).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { count: 1, pages: 1, url: "https://example.test/produkt/artikel", withEnergy: 0 },
            },
        ]);
        expect(run(energyLabelQuestion, withProduct("Fernseher OLED 55 Zoll", "<p>Energieeffizienzklasse: E</p>"))).toMatchObject([
            { values: { count: 1, withEnergy: 1 } },
        ]);
    });

    it.each([
        ["Waschmaschine Frontlader 8 kg"],
        ["Einbaukühlschrank 140 cm"],
        ["Geschirrspüler 60 cm"],
        ["Gefriertruhe 200 Liter"],
        ["Wäschetrockner Wärmepumpe"],
        ["Backofen Einbau"],
        ["Dunstabzugshaube 60 cm"],
        ["LED-Lampe E27 warmweiß"],
        ["Leuchtmittel Halogen"],
        ["Glühbirne klar"],
        ["Smartphone 128 GB"],
        ["Tablet 10 Zoll"],
        ["Monitor 27 Zoll"],
        ["Smart-TV 50 Zoll"],
        ["Winterreifen 205/55 R16 91H"],
        ["Sommerreifen für den Kleinwagen"],
        ["Samsung Refrigerator 300 l"],
        ["Bosch washing machine 9 kg"],
    ])("takes the heading %s as a product with an energy label", (title) => {
        expect(run(energyLabelQuestion, withProduct(title))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
    });

    it("takes the name in the structured data and the words of the address too", () => {
        const structured = pageAt(
            "/produkt/a1",
            html(
                "Artikel",
                '<main><h1>Artikel A1</h1><p>199,00 €</p></main><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Waschmaschine A1","offers":{"@type":"Offer","price":"199"}}</script>',
            ),
            { role: "sample" },
        );
        // Without a heading and a structured name, the title and the address name the product.
        const byAddress = pageAt("/produkt/bosch-kuehlschrank-weiss", html("Artikel", "<main><p>199,00 €</p><button>In den Warenkorb</button></main>"), {
            role: "sample",
        });

        expect(run(energyLabelQuestion, shop({ product: false, extraPages: [structured] }))).toMatchObject([{ values: { count: 1 } }]);
        expect(run(energyLabelQuestion, shop({ product: false, extraPages: [byAddress] }))).toMatchObject([{ values: { count: 1 } }]);
    });

    it.each([
        ["Haartrockner 2200 W"],
        ["Babymonitor mit Kamera"],
        ["Gymnastikreifen 80 cm"],
        ["Fahrradreifen 28 Zoll 700x25c"],
        ["Kunststoff Schlauch"],
        ["Fernseher Wandhalterung"],
        ["Kühlschrankmagnet Set"],
        ["Handyhülle Silikon"],
        ["Ersatzfilter für Geschirrspüler"],
        ["LED Band 5 m"],
        ["Kaffee 500 g"],
        ["TV-Möbel Eiche"],
        ["Spülmaschinen-Tabs 60 Stück"],
        ["Akku-Bohrschrauber 18 V"],
        ["Kühlschrank Organizer 4er Set"],
        ["Backofen Thermometer"],
        ["Monitor Arm Gasdruckfeder"],
        ["Smartphone Gimbal"],
        ["Herzfrequenz-Monitor Brustgurt"],
        ["Baby Monitor Kamera"],
        ["Vitamin D3 Tablets"],
        ["Apple TV 4K"],
        ["Handy für Senioren"],
        ["Handy Kette Perlen"],
        ["Motorradreifen 180/55 ZR17"],
        ["Schneeketten 205/55 R16"],
    ])("does not take %s for a product with an energy label", (title) => {
        expect(run(energyLabelQuestion, withProduct(title))).toStrictEqual([]);
    });

    it("reads only the last part of an address, so a category of TV and audio makes no television", () => {
        expect(run(energyLabelQuestion, shop({ product: false, extraPages: [productAt("/tv-audio/soundbar-x", "Modell X")] }))).toStrictEqual([]);
    });

    it.each(["Energieeffizienzklasse A bis G", "Skala A-G", "Klassen A – G", "A to G"])("takes %s as a word for the scale of classes", (text) => {
        expect(run(energyLabelQuestion, withProduct("Fernseher OLED 55 Zoll", `<p>${text}</p>`))).toMatchObject([{ values: { withEnergy: 1 } }]);
    });

    it("does not take a word in running text, a footer or a menu for a product", () => {
        const input = withProduct("Kaffee 500 g", "<p>Passt zu jedem Fernseher und jeder Waschmaschine.</p>", '<a href="/kategorie/fernseher">Fernseher</a>');

        expect(run(energyLabelQuestion, input)).toStrictEqual([]);
    });

    it("reads the words for the label in the text outside navigation and footer, not in the footer", () => {
        const input = withProduct("Fernseher OLED 55 Zoll", "", "<p>Alle Angaben zur Energieeffizienzklasse im Datenblatt</p>");

        expect(run(energyLabelQuestion, input)).toMatchObject([{ values: { count: 1, withEnergy: 0 } }]);
    });

    it.each(["Energielabel", "Produktdatenblatt", "EPREL", "Energy label", "Reifenkennzeichnung: Nasshaftung B"])(
        "takes %s as a word for the label",
        (text) => {
            expect(run(energyLabelQuestion, withProduct("Fernseher OLED 55 Zoll", `<p>${text}</p>`))).toMatchObject([{ values: { withEnergy: 1 } }]);
        },
    );

    it("names a page without a word first, and counts only the pages of a group", () => {
        const input = shop({
            product: false,
            extraPages: [
                productAt("/produkt/tv", "Fernseher A", "<p>Energielabel</p>"),
                productAt("/produkt/tee", "Tee 100 g"),
                productAt("/produkt/wm", "Waschmaschine B"),
            ],
        });

        expect(run(energyLabelQuestion, input)).toMatchObject([{ values: { count: 2, pages: 3, url: "https://example.test/produkt/wm", withEnergy: 1 } }]);
    });

    it("does not apply to a site that is no shop or one that ships no goods, and is not tested without a product page", () => {
        expect(run(energyLabelQuestion, nonShop())).toMatchObject([{ state: "not-applicable", values: { reason: "no-shop" } }]);
        // A customer under Art. 2 no. 16 of Regulation (EU) 2017/1369 is one whatever the purpose, so a shop for businesses is asked too.
        expect(run(energyLabelQuestion, shop({ answers: { audience: "businesses" }, product: { title: "Waschmaschine" } }))).toMatchObject([
            { state: "owner-question" },
        ]);
        expect(run(energyLabelQuestion, shop({ answers: { physicalGoods: "no" } }))).toMatchObject([
            { state: "not-applicable", values: { reason: "owner-answer" } },
        ]);
        expect(run(energyLabelQuestion, shop({ product: false }))).toMatchObject([{ state: "not-tested", values: { reason: "no-product-page" } }]);
        expect(run(energyLabelQuestion, shop({ startPage: { body: "", status: 503 } }))).toMatchObject([{ state: "not-tested" }]);
    });

    it("does not read a product page that did not answer with 200", () => {
        const failed = pageAt("/produkt/tv", html("TV", "<h1>Fernseher</h1><p>9,00 €</p><button>In den Warenkorb</button>"), { role: "sample", status: 404 });

        expect(run(energyLabelQuestion, shop({ product: false, extraPages: [failed] }))).toMatchObject([
            { state: "not-tested", values: { reason: "no-product-page" } },
        ]);
    });

    it("runs for Germany and Austria, and not for Switzerland, also with the EU target", () => {
        for (const area of ["at", "de"] as const) {
            expect(run(energyLabelQuestion, withProduct("Fernseher OLED"), areaContext({ area })), area).toMatchObject([{ state: "owner-question" }]);
        }

        for (const context of [areaContext({ area: "ch" }), areaContext({ area: "ch", areaRules: ["ch"], euTarget: true })]) {
            expect(run(energyLabelQuestion, withProduct("Fernseher OLED"), context)).toMatchObject([
                { state: "not-applicable", values: { area: "ch", reason: "law-elsewhere" } },
            ]);
        }
    });

    it("cites the Regulations, puts no verdict in the question, and says what the search cannot see", () => {
        const { de, en } = energyLabelQuestion.messages;

        expect(energyLabelQuestion.basis.map((entry) => entry.reference)).toStrictEqual([
            "Verordnung (EU) 2017/1369 Art. 5 Abs. 1",
            "Verordnung (EU) 2020/740 Art. 6 Abs. 7",
        ]);
        expect(de.observation).toContain("Art. 5 Abs. 1 der Verordnung (EU) 2017/1369");
        expect(de.observation).toContain("Art. 6 Abs. 7 der Verordnung (EU) 2020/740");
        expect(de.observation).toContain("nur als Bild ohne Text eingebunden ist, wird nicht gelesen");
        expect(en.observation).toContain("Art. 5(1) of Regulation (EU) 2017/1369");
        expect(en.observation).toContain("only an image without text is not read");
        expect(`${de.observation} ${en.observation}`).not.toMatch(/violat|rechtswidrig|Verstoß|Bußgeld/i);
    });
});

describe("shop-textile-fibre-question", () => {
    it("asks when a product page names clothing, and counts the pages with a fibre share and with a word for the composition", () => {
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit"))).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { count: 1, pages: 1, url: "https://example.test/produkt/artikel", withComposition: 0, withShare: 0 },
            },
        ]);
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit", "<p>Material: 98 % Baumwolle, 2 % Elasthan</p>"))).toMatchObject([
            { values: { withComposition: 0, withShare: 1 } },
        ]);
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit", "<p>Materialzusammensetzung siehe Etikett</p>"))).toMatchObject([
            { values: { withComposition: 1, withShare: 0 } },
        ]);
    });

    it.each([
        ["Jeanshose Slim"],
        ["T-Shirt Basic"],
        ["Sommerkleid blau"],
        ["Wollpullover"],
        ["Socken 5er Pack"],
        ["Stoff Meterware Leinen"],
        ["Bettwäsche 135 x 200"],
        ["Handtuch Frottee"],
        ["Summer dress"],
        ["Hemd bügelfrei"],
        ["T-Shirt Farbe Rot"],
        ["Kleider Set"],
    ])("takes the heading %s as a textile product", (title) => {
        expect(run(textileFibreQuestion, withProduct(title))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
    });

    it.each([
        ["Kunststoff Box"],
        ["Klebstoff 100 g"],
        ["Treibstoff Additiv"],
        ["Textilfarbe schwarz"],
        ["Waschmittel für Wolle"],
        ["Kleiderbügel Holz"],
        ["Hosenträger"],
        ["Kaffee 500 g"],
        ["Schale Keramik"],
        ["Hemd bügelfrei Spray"],
        ["Garden Hose 30 m"],
        ["Jumper Wires 40 Stück"],
        ["Paper Towels 8 Rollen"],
        ["Handtuch Halter Edelstahl"],
        ["Shirt Flexfolie A4"],
        ["Lederjacke Biker"],
    ])("does not take %s for a textile product", (title) => {
        expect(run(textileFibreQuestion, withProduct(title))).toStrictEqual([]);
    });

    it("does not take a tax rate for a fibre share", () => {
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit", "<p>inkl. 19 % MwSt.</p><p>Polyester-Futter</p>"))).toMatchObject([
            { values: { withShare: 0 } },
        ]);
    });

    it.each(["100 % Merinowolle", "Polyamid 80%", "95 % cotton, 5 % elastane", "65 % Polyester, 35 % Viskose"])("takes %s as a fibre share", (text) => {
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit", `<p>${text}</p>`))).toMatchObject([{ values: { withShare: 1 } }]);
    });

    it("reads the text outside navigation and footer, not the footer", () => {
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit", "", "<p>100 % Baumwolle in allen Hosen</p>"))).toMatchObject([
            { values: { withShare: 0 } },
        ]);
    });

    it("does not apply to a site that is no shop or one that ships no goods, is not tested without a product page, and is not run for Switzerland", () => {
        expect(run(textileFibreQuestion, nonShop())).toMatchObject([{ state: "not-applicable", values: { reason: "no-shop" } }]);
        expect(run(textileFibreQuestion, shop({ answers: { physicalGoods: "no" } }))).toMatchObject([{ state: "not-applicable" }]);
        expect(run(textileFibreQuestion, shop({ product: false }))).toMatchObject([{ state: "not-tested", values: { reason: "no-product-page" } }]);
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit"), areaContext({ area: "ch", areaRules: ["ch"], euTarget: true }))).toMatchObject([
            { state: "not-applicable", values: { reason: "law-elsewhere" } },
        ]);
        expect(run(textileFibreQuestion, withProduct("Jeans Slim Fit"), areaContext({ area: "at" }))).toMatchObject([{ state: "owner-question" }]);
    });

    it("cites Art. 16 of the Regulation and puts no verdict in the question", () => {
        const { de, en } = textileFibreQuestion.messages;

        expect(textileFibreQuestion.basis.map((entry) => entry.reference)).toStrictEqual(["Verordnung (EU) 1007/2011 Art. 16 Abs. 1"]);
        expect(de.observation).toContain("Art. 16 Abs. 1 der Verordnung (EU) 1007/2011");
        expect(de.observation).toContain("Anhang V");
        expect(en.observation).toContain("Art. 16(1) of Regulation (EU) 1007/2011");
        expect(`${de.observation} ${en.observation}`).not.toMatch(/violat|rechtswidrig|Verstoß|Bußgeld/i);
    });
});

describe("shop-battery-information-question", () => {
    it("asks when a product page names a battery, and counts the pages that have a word for waste batteries", () => {
        expect(run(batteryInformationQuestion, withProduct("Batterien AA 24er Pack"))).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { count: 1, url: "https://example.test/produkt/artikel", withInformation: 0 },
            },
        ]);
    });

    it.each([
        ["Knopfzelle CR2032"],
        ["Akku für Bohrmaschine 18 V"],
        ["Ersatzakku für Laptop"],
        ["Autobatterie 70 Ah"],
        ["Akkus AAA 4er"],
        ["Rechargeable batteries AA"],
        ["Batterie 9 V"],
    ])("takes the heading %s as a battery", (title) => {
        expect(run(batteryInformationQuestion, withProduct(title))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
    });

    it.each([
        ["Akkuschrauber 18 V"],
        ["USB Kabel für Akku"],
        ["Feuerwerk Batterie 49 Schuss"],
        ["Batterie Sternenregen 100 Schuss"],
        ["Brause Batterie Thermostat"],
        ["Akku Rasenmäher"],
        ["Akku-Rasenmäher"],
        ["Akku-Bohrschrauber 18 V"],
        ["Akku Staubsauger"],
        ["Mischbatterie Küche"],
        ["Feuerwerksbatterie"],
        ["Batterieladegerät"],
        ["Batteriefach Halter"],
        ["Batterietester digital"],
        ["Kaffee 500 g"],
        ["Powerbank 10000 mAh"],
    ])("does not take %s for a battery", (title) => {
        expect(run(batteryInformationQuestion, withProduct(title))).toStrictEqual([]);
    });

    it("counts the words for waste batteries on any page that was read, the footer and the legal pages included", () => {
        const input = shop({
            product: false,
            extraPages: [
                productAt("/produkt/aa", "Batterien AA", "", "<p>Altbatterien können im Handel unentgeltlich zurückgegeben werden.</p>"),
                pageAt("/batterien", html("Batterien", "<h1>Hinweise zur Batterieverordnung</h1>")),
            ],
        });

        expect(run(batteryInformationQuestion, input)).toMatchObject([{ state: "owner-question", values: { count: 1, withInformation: 2 } }]);
    });

    it("does not take the address of a cordless drill for a battery", () => {
        expect(
            run(batteryInformationQuestion, shop({ product: false, extraPages: [productAt("/produkt/akku-bohrschrauber-18v", "Modell 18")] })),
        ).toStrictEqual([]);
    });

    it("is run for Germany only", () => {
        expect(run(batteryInformationQuestion, withProduct("Batterien AA"), areaContext({ area: "de" }))).toMatchObject([{ state: "owner-question" }]);

        for (const area of ["at", "ch"] as const) {
            expect(run(batteryInformationQuestion, withProduct("Batterien AA"), areaContext({ area }))).toMatchObject([
                { state: "not-applicable", values: { area, note: "battery-information", reason: "law-elsewhere" } },
            ]);
        }
    });

    it("asks a shop for businesses too: the Regulation names end users, private households or others", () => {
        expect(run(batteryInformationQuestion, shop({ answers: { audience: "businesses" }, product: { title: "Batterien AA" } }))).toMatchObject([
            { state: "owner-question" },
        ]);
    });

    it("does not apply to a site that is no shop or one that ships no goods, and is not tested without a product page", () => {
        expect(run(batteryInformationQuestion, nonShop())).toMatchObject([{ state: "not-applicable", values: { reason: "no-shop" } }]);
        expect(run(batteryInformationQuestion, shop({ answers: { physicalGoods: "no" } }))).toMatchObject([{ state: "not-applicable" }]);
        expect(run(batteryInformationQuestion, shop({ product: false }))).toMatchObject([{ state: "not-tested", values: { reason: "no-product-page" } }]);
    });

    it("cites the Regulation and the Act, says the information may be enclosed, and puts no verdict in the question", () => {
        const { de, en } = batteryInformationQuestion.messages;

        expect(batteryInformationQuestion.basis.map((entry) => entry.reference)).toStrictEqual([
            "Verordnung (EU) 2023/1542 Art. 74 Abs. 4",
            "BattDG § 24 Abs. 3",
        ]);
        expect(de.observation).toContain("§ 24 Abs. 3 BattDG");
        expect(de.observation).toContain("18. August 2025");
        expect(de.observation).toContain("der Warensendung schriftlich beifügen");
        expect(en.observation).toContain("enclose it in writing with the parcel");
        expect(`${de.observation} ${en.observation}`).not.toMatch(/violat|rechtswidrig|Verstoß|Bußgeld/i);
    });
});

describe("what counts as a product page and as its name", () => {
    /** A page with a header link to buy, a price and a button in its main text. */
    const offerAt = (path: string, title: string, { head = "", header = "", json = "" }: { head?: string; header?: string; json?: string } = {}) =>
        pageAt(
            path,
            `<!doctype html><html lang="de"><head><title>${title}</title>${head}</head><body><header>${header}</header><main><h1>${title}</h1><p>ab 399,00 €</p><button type="submit">In den Warenkorb</button></main>${json}</body></html>`,
            { role: "sample" },
        );
    const ld = (data: unknown): string => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    const inputOf = (...pages: ReturnType<typeof pageAt>[]): ShopScan => shop({ product: false, extraPages: pages });
    const RULES = [energyLabelQuestion, textileFibreQuestion, batteryInformationQuestion] as const;

    it.each([
        ["/ratgeber/welcher-fernseher", "Welcher Fernseher passt zu mir?"],
        ["/blog/kleider-richtig-waschen", "Kleider richtig waschen"],
        ["/magazin/batterien-aa-im-test", "Batterien AA im Test"],
    ])("does not take the guide %s for a product page, although it has a price, a button and a link to buy", (path, title) => {
        const input = inputOf(offerAt(path, title, { header: '<a href="/shop">Jetzt kaufen</a>' }));

        for (const rule of RULES) {
            expect(run(rule, input), `${rule.id} ${path}`).toStrictEqual([]);
        }
    });

    it("does not take a page for a product page when the price and the button are only in the navigation and the footer", () => {
        const page = pageAt(
            "/info/batterien-entsorgen",
            html(
                "Batterien AA entsorgen",
                '<header><nav><a href="/shop">Jetzt kaufen ab 9,90 €</a></nav></header><main><h1>Batterien AA entsorgen</h1><p>So geht es.</p></main><footer><button>In den Warenkorb</button><p>ab 9,90 €</p></footer>',
            ),
            { role: "sample" },
        );

        expect(run(batteryInformationQuestion, inputOf(page))).toStrictEqual([]);
    });

    it("says no page was read only when none was: a page that was read and left out is no reason for that text", () => {
        expect(run(energyLabelQuestion, shop({ product: false }))).toMatchObject([{ state: "not-tested", values: { reason: "no-product-page" } }]);
        expect(run(energyLabelQuestion, inputOf(offerAt("/ratgeber/fernseher", "Fernseher kaufen")))).toStrictEqual([]);
    });

    it("lets an offer win over og:type article, and lets only structured data of an article type or the address make an article", () => {
        const og = '<meta property="og:type" content="article">';
        const product = ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Fernseher OLED 55 Zoll",
            offers: { "@type": "Offer", price: "399" },
        });

        expect(run(energyLabelQuestion, inputOf(offerAt("/produkt/tv-1", "Fernseher OLED 55 Zoll", { head: og, json: product })))).toMatchObject([
            { state: "owner-question" },
        ]);
        expect(run(energyLabelQuestion, inputOf(offerAt("/produkt/tv-2", "Fernseher OLED 55 Zoll", { head: og })))).toStrictEqual([]);
        expect(
            run(energyLabelQuestion, inputOf(offerAt("/produkt/tv-3", "Fernseher OLED 55 Zoll", { json: ld({ "@type": "BlogPosting", headline: "x" }) }))),
        ).toStrictEqual([]);
        expect(run(energyLabelQuestion, withProduct("Fernseher OLED 55 Zoll", "", "", "/artikel/4711"))).toMatchObject([{ state: "owner-question" }]);
    });

    it("does not take a category page for a product page: several tiles with a button each, or several products in the structured data and none that the page is about", () => {
        const tiles = ["Fernseher A", "Fernseher B", "Fernseher C", "Fernseher D"]
            .map((name) => `<div><h2>${name}</h2><p>299,00 €</p><button>In den Warenkorb</button></div>`)
            .join("");
        const category = pageAt("/kategorie/fernseher", html("Fernseher", `<main><h1>Fernseher</h1>${tiles}</main>`), { role: "sample" });
        const products = ld({
            "@context": "https://schema.org",
            "@graph": ["Fernseher A", "Fernseher B"].map((name) => ({ "@type": "Product", name, offers: { "@type": "Offer", price: "299" } })),
        });
        const listed = pageAt(
            "/kategorie/elektronik",
            html("Elektronik", `<main><h1>Elektronik</h1><p>299,00 €</p><button>In den Warenkorb</button></main>${products}`),
            { role: "sample" },
        );

        expect(run(energyLabelQuestion, inputOf(category))).toStrictEqual([]);
        expect(run(energyLabelQuestion, inputOf(listed))).toStrictEqual([]);
    });

    it("reads the address only when nothing else names the page, so a natural address does not undo an exclusion", () => {
        for (const [path, title] of [
            ["/produkt/tv-moebel-eiche", "TV-Möbel Eiche"],
            ["/produkt/geschirrspueler-tabs-60", "Classic Tabs 60 Stück"],
            ["/produkt/kleider-buegel-holz", "Kleiderbügel Holz"],
        ] as const) {
            const input = withProduct(title, "", "", path);

            expect(run(energyLabelQuestion, input), path).toStrictEqual([]);
            expect(run(textileFibreQuestion, input), path).toStrictEqual([]);
        }
    });

    it("reads only the product that the page is about, not related products that come first in the structured data or as Microdata", () => {
        const product = (name: string, url?: string) => ({
            "@type": "Product",
            name,
            offers: { "@type": "Offer", price: "12.90" },
            ...(url === undefined ? {} : { url }),
        });
        const graph = ld({
            "@context": "https://schema.org",
            "@graph": [product("Fernseher 55 Zoll"), product("Jeans Slim"), product("Kaffee 500 g", "https://example.test/produkt/kaffee-2")],
        });
        const byUrl = pageAt("/produkt/kaffee-2", html("Kaffee", `<main><h1>Unser Kaffee</h1><p>12,90 €</p><button>In den Warenkorb</button></main>${graph}`), {
            role: "sample",
        });
        const byName = pageAt(
            "/produkt/kaffee-5",
            html(
                "Kaffee",
                `<main><h1>Kaffee 500 g</h1><p>12,90 €</p><button>In den Warenkorb</button><section><h2>Ähnliche Produkte</h2><div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Fernseher 55 Zoll</span><div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="299"></div></div><div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Kaffee 500 g</span><div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="12.90"></div></div></section></main>`,
            ),
            { role: "sample" },
        );

        for (const page of [byUrl, byName]) {
            for (const rule of [energyLabelQuestion, textileFibreQuestion]) {
                expect(run(rule, inputOf(page)), `${rule.id} ${page.finalUrl}`).toStrictEqual([]);
            }
        }
    });

    it("reads the heading of a page once for all the rules and steps that ask for it", () => {
        const page = pageAt(
            "/produkt/tv-8",
            html("Fernseher OLED 55 Zoll", "<main><h1>Fernseher OLED 55 Zoll</h1><p>399,00 €</p><button>In den Warenkorb</button></main>"),
            { role: "sample" },
        );
        const views = shopSiteOf(inputOf(page).http).views.filter((view) => view.page.finalUrl === page.finalUrl);
        const exec = vi.spyOn(RegExp.prototype, "exec");

        try {
            expect(productViews({ ...shopSiteOf(inputOf(page).http), views })).toHaveLength(1);
            expect(energyProducts(views)).toHaveLength(1);
            expect(textileProducts(views)).toStrictEqual([]);
            expect(batteryProducts(views)).toStrictEqual([]);

            // `isArticle`, `isOffer` and `nameOf` of every step ask for the heading: the opening tag is looked for once.
            expect(exec.mock.contexts.filter((regexp) => regexp instanceof RegExp && regexp.source.startsWith("<h1")).length).toBe(1);
        } finally {
            exec.mockRestore();
        }
    });

    it("gives up on a hostile 2 MiB body of repeated <h1> after a few openings, and names the page by its title", () => {
        const hostile = pageAt(
            "/produkt/tv-9",
            html("Fernseher OLED 55 Zoll", `<main><p>399,00 €</p><button>In den Warenkorb</button>${"<h1>".repeat(512 * 1024)}</main>`),
            { role: "sample" },
        );
        const views = shopSiteOf(inputOf(hostile).http).views.filter((view) => view.page.finalUrl === hostile.finalUrl);
        const exec = vi.spyOn(RegExp.prototype, "exec");

        try {
            // The heading never closes, so there is none: the name falls back to the title, which names a television.
            expect(energyProducts(views).map((entry) => entry.shown)).toStrictEqual(["Fernseher OLED 55 Zoll"]);
            expect(productViews({ ...shopSiteOf(inputOf(hostile).http), views })).toHaveLength(1);

            // Five openings are tried, once, however many steps ask: the work does not grow with the body.
            expect(exec.mock.contexts.filter((regexp) => regexp instanceof RegExp && regexp.source.startsWith("<h1")).length).toBeLessThanOrEqual(5);
        } finally {
            exec.mockRestore();
        }
        // Building and reading a 2 MiB page takes seconds on a loaded machine; the bound above is the count, not the time.
    }, 60_000);

    it("skips a first heading that is too long to be one (a logo drawn inside it) and reads the next", () => {
        const logo = `<h1><svg>${"<path d='M0 0'/>".repeat(60)}</svg></h1>`;
        const page = pageAt(
            "/produkt/x-1",
            html("Shop", `<header>${logo}</header><main><h1>Fernseher OLED 55 Zoll</h1><p>399,00 €</p><button>In den Warenkorb</button></main>`),
            { role: "sample" },
        );

        expect(run(energyLabelQuestion, inputOf(page))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
    });

    it("takes a ProductGroup for the product of the page, with the offers of its variants, and does not count the variants as other products", () => {
        const variant = (name: string) => ({ "@type": "Product", name, offers: { "@type": "Offer", price: "399" } });
        const group = ld({
            "@context": "https://schema.org",
            "@type": "ProductGroup",
            name: "Fernseher OLED 55 Zoll",
            hasVariant: [variant("Fernseher OLED 55 Zoll schwarz"), variant("Fernseher OLED 55 Zoll silber")],
        });
        const graph = ld({
            "@context": "https://schema.org",
            "@graph": [
                { "@id": "#g", "@type": "ProductGroup", name: "Fernseher OLED 55 Zoll", hasVariant: [{ "@id": "#a" }, { "@id": "#b" }] },
                {
                    "@id": "#a",
                    "@type": "Product",
                    isVariantOf: { "@id": "#g" },
                    name: "Fernseher OLED 55 Zoll schwarz",
                    offers: { "@type": "Offer", price: "399" },
                },
                {
                    "@id": "#b",
                    "@type": "Product",
                    isVariantOf: { "@id": "#g" },
                    name: "Fernseher OLED 55 Zoll silber",
                    offers: { "@type": "Offer", price: "399" },
                },
            ],
        });
        // No price and no button in the text: only the structured data of the group says the page offers the product.
        const bare = (path: string, json: string) =>
            pageAt(path, html("Fernseher OLED 55 Zoll", `<main><h1>Fernseher OLED 55 Zoll</h1></main>${json}`), { role: "sample" });
        const withoutOffer = ld({
            "@context": "https://schema.org",
            "@type": "ProductGroup",
            name: "Fernseher OLED 55 Zoll",
            hasVariant: [{ "@type": "Product", name: "Fernseher OLED 55 Zoll schwarz" }],
        });

        expect(run(energyLabelQuestion, inputOf(bare("/produkt/tv-g1", group)))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
        expect(run(energyLabelQuestion, inputOf(bare("/produkt/tv-g2", graph)))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
        // A group without any offer is no offer page: the rule has no product page to ask about.
        expect(run(energyLabelQuestion, inputOf(bare("/produkt/tv-g3", withoutOffer)))).toMatchObject([
            { state: "not-tested", values: { reason: "no-product-page" } },
        ]);
    });

    it("does not take a product page for a listing because it shows its button more than once, or several prices, and still takes a page of tiles for one", () => {
        const sticky = pageAt(
            "/produkt/tv-10",
            html(
                "Fernseher OLED 55 Zoll",
                '<main><h1>Fernseher OLED 55 Zoll</h1><p><s>499,00 €</s> 399,00 €</p><p>(7,25 € pro 100 g)</p><p>Versandkostenfrei ab 50,00 €</p><button>In den Warenkorb</button><button>Jetzt kaufen</button><div class="sticky"><p>399,00 €</p><button>In den Warenkorb</button></div></main>',
            ),
            { role: "sample" },
        );
        const tiles = ["Fernseher A", "Fernseher B", "Fernseher C"]
            .map((name) => `<div><h2>${name}</h2><p>299,00 €</p><button>In den Warenkorb</button></div>`)
            .join("");
        const category = pageAt("/kategorie/fernseher-2", html("Fernseher", `<main><h1>Fernseher</h1>${tiles}</main>`), { role: "sample" });
        // A price that the shop's price pattern does not read (no cents) counts for no tile: a limit of the pattern, and one tile with a read price is no listing.
        const unread = ["Fernseher A", "Fernseher B", "Fernseher C"]
            .map((name) => `<div><h2>${name}</h2><p>299 EUR</p><button>In den Warenkorb</button></div>`)
            .join("");
        const noCents = pageAt("/kategorie/fernseher-3", html("Fernseher", `<main><h1>Fernseher</h1><p>ab 299,00 €</p>${unread}</main>`), { role: "sample" });

        expect(run(energyLabelQuestion, inputOf(sticky))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
        expect(run(energyLabelQuestion, inputOf(category))).toStrictEqual([]);
        expect(run(energyLabelQuestion, inputOf(noCents))).toMatchObject([{ state: "owner-question", values: { count: 1 } }]);
    });

    it("reads the heading with markup inside, and cuts the shop's name from a title that has to stand in for it", () => {
        const wrapped = pageAt(
            "/produkt/kaffee-3",
            html("Kaffee 500 g | Hosen & Handy Outlet", "<main><h1><span>Kaffee 500 g</span></h1><p>12,90 €</p><button>In den Warenkorb</button></main>"),
            { role: "sample" },
        );
        const noHeading = pageAt(
            "/produkt/kaffee-4",
            html("Kaffee 500 g | Hosen Fernseher Outlet", "<main><p>12,90 €</p><button>In den Warenkorb</button></main>"),
            { role: "sample" },
        );

        for (const page of [wrapped, noHeading]) {
            for (const rule of [energyLabelQuestion, textileFibreQuestion]) {
                expect(run(rule, inputOf(page)), rule.id).toStrictEqual([]);
            }
        }

        expect(
            run(
                energyLabelQuestion,
                inputOf(
                    pageAt("/produkt/x", html("Fernseher 55 Zoll | Beispiel Shop", "<main><p>12,90 €</p><button>In den Warenkorb</button></main>"), {
                        role: "sample",
                    }),
                ),
            ),
        ).toMatchObject([{ values: { count: 1, product: "Fernseher 55 Zoll" } }]);
    });

    it("shows one name when the heading and the structured data give the same", () => {
        const data = ld({ "@context": "https://schema.org", "@type": "Product", name: "Fernseher OLED 55 Zoll", offers: { "@type": "Offer", price: "399" } });
        const [finding] = run(energyLabelQuestion, inputOf(offerAt("/produkt/tv-9", "Fernseher OLED 55 Zoll", { json: data })));

        expect(finding?.values.product).toBe("Fernseher OLED 55 Zoll");
    });

    it("gives the name of the product in the result and sets the page", () => {
        const [energy] = run(energyLabelQuestion, withProduct("Fernseher OLED 55 Zoll"));
        const [textile] = run(textileFibreQuestion, withProduct("Jeans Slim Fit"));
        const [battery] = run(batteryInformationQuestion, withProduct("Batterien AA 24er Pack"));

        expect(energy).toMatchObject({ page: "https://example.test/produkt/artikel", values: { product: "Fernseher OLED 55 Zoll" } });
        expect(textile).toMatchObject({ page: "https://example.test/produkt/artikel", values: { product: "Jeans Slim Fit" } });
        expect(battery).toMatchObject({ page: "https://example.test/produkt/artikel", values: { product: "Batterien AA 24er Pack" } });
    });

    it("keeps the anchor of a question the same when another product page is read or listed first, and picks the example by address", () => {
        const a = productAt("/produkt/tv-a", "Fernseher A");
        const zero = productAt("/produkt/tv-0", "Fernseher Null");
        const before = run(energyLabelQuestion, inputOf(a));
        const after = run(energyLabelQuestion, inputOf(zero, a));
        const reversed = run(energyLabelQuestion, inputOf(a, zero));
        const anchorOfFirst = (findings: ReturnType<typeof run>): string => {
            const [first] = findings;

            const observation = formatMessage(energyLabelQuestion.messages.de.observation, first?.values ?? {})
                .map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value))
                .join("");

            return anchorOf("shop-energy-label-question", observation);
        };

        expect(anchorOfFirst(before)).toBe("shop-energy-label-question");
        expect(anchorOfFirst(after)).toBe(anchorOfFirst(before));
        expect(anchorOfFirst(reversed)).toBe(anchorOfFirst(before));
        // The example is the first address in code-point order, whatever order the pages were read in.
        expect(after[0]?.values.url).toBe("https://example.test/produkt/tv-0");
        expect(reversed[0]?.values.url).toBe("https://example.test/produkt/tv-0");
        expect(after[0]?.page).toBe("https://example.test/produkt/tv-0");
    });

    it("is part of the registered shop rules, and a shop with a light source page gets the energy question next to the others", () => {
        const findings = runRules(shopRules, withProduct("Leuchtmittel E27 Halogen"));

        expect(findings.find((finding) => finding.ruleId === "shop-energy-label-question")).toMatchObject({ kind: "owner-question", state: "owner-question" });
        expect(findings.filter((finding) => ["shop-textile-fibre-question", "shop-battery-information-question"].includes(finding.ruleId))).toStrictEqual([]);
    });

    it("words the battery question for Austria and Switzerland with its own reason: Austria is told the Regulation applies directly, Switzerland is not", () => {
        for (const area of ["at", "ch"] as const) {
            const [finding] = run(batteryInformationQuestion, withProduct("Batterien AA"), areaContext({ area }));
            const text = { de: notRunReason("law-elsewhere", "de", finding?.values), en: notRunReason("law-elsewhere", "en", finding?.values) };

            expect(text.de).toContain("§ 24 Abs. 3 BattDG");
            expect(text.de).toContain(area === "at" ? "Österreich" : "Schweiz");
            expect(text.en).toContain("§ 24(3) BattDG");
            expect(text.de).not.toContain("nicht gilt oder dort anders geregelt ist");
            expect(text.de.includes("gilt in Österreich unmittelbar"), area).toBe(area === "at");
            expect(text.en.includes("applies directly in Austria"), area).toBe(area === "at");
            expect(text.de.includes("Ob die Verordnung (EU) 2023/1542 für diese Website gilt"), area).toBe(area === "ch");
        }
    });
});

describe("a name that shares a word with a product of a group", () => {
    it.each([
        ["Studio Monitor 5 Zoll"],
        ["In-Ear Monitor Pro"],
        ["CO2 Monitor Raumluft"],
        ["Dishwasher Tablets 60 Stück"],
        ["Geschirrspüler Salz 2 kg"],
        ["Smartphone Stativ"],
        ["Alufelge 7x16 für 205/55 R16"],
        ["Halter für Fernseher"],
        ["Wandhalterung für Fernseher 55 Zoll"],
    ])("does not take %s for an energy label product", (title) => {
        expect(run(energyLabelQuestion, withProduct(title))).toStrictEqual([]);
    });

    it.each([
        ["Gaming Monitor 27 Zoll"],
        ["Monitor 24 Zoll Full HD"],
        ["Geschirrspüler 60 cm"],
        ["Smartphone 128 GB"],
        ["Fernseher für Hotels"],
        ["Michelin Pilot Sport 205/55 R16 91V"],
        ["Kühlschrank für Camping"],
    ])("still takes %s for an energy label product", (title) => {
        expect(run(energyLabelQuestion, withProduct(title))).toMatchObject([{ state: "owner-question" }]);
    });

    it.each([["Water Hose 20 m"], ["Garden Hose 30 m"], ["Gartenschlauch Hose"], ["Pool Hose Set"]])("does not take %s for a textile product", (title) => {
        expect(run(textileFibreQuestion, withProduct(title))).toStrictEqual([]);
    });

    it.each([["Baby Hose Set"], ["Kinder Jeans Slim"], ["Baby Body Langarm Kleid"], ["Pullover für Kinder"]])(
        "still asks the textile question for %s",
        (title) => {
            expect(run(textileFibreQuestion, withProduct(title))).toMatchObject([{ state: "owner-question" }]);
        },
    );

    it.each([["Akku Taschenlampe"], ["Akku Zahnbürste"], ["Akku Rasierer"], ["Batteriebox für 8 AA Zellen"]])("does not take %s for a battery", (title) => {
        expect(run(batteryInformationQuestion, withProduct(title))).toStrictEqual([]);
    });

    it("reads at most a few hundred characters of a name, so a title that never ends costs little", () => {
        const inside = pageAt("/produkt/lang", html(`Batterien AA ${"x".repeat(200_000)}`, "<main><p>12,90 €</p><button>In den Warenkorb</button></main>"), {
            role: "sample",
        });
        const beyond = pageAt("/produkt/lang2", html(`Batterien ${"x".repeat(200_000)} AA`, "<main><p>12,90 €</p><button>In den Warenkorb</button></main>"), {
            role: "sample",
        });

        // `AA` is inside the part that is read in the first and beyond it in the second, so the second battery has no size in the name that was read.
        expect(run(batteryInformationQuestion, shop({ product: false, extraPages: [inside] }))).toMatchObject([{ state: "owner-question" }]);
        expect(run(batteryInformationQuestion, shop({ product: false, extraPages: [beyond] }))).toStrictEqual([]);
    });
});
