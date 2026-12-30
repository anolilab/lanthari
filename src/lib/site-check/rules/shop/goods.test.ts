/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import ageCheckQuestion from "@/lib/site-check/rules/shop/age-check-question";
import { nonShop, shop } from "@/lib/site-check/rules/shop/fixtures";
import packagingRegisterQuestion from "@/lib/site-check/rules/shop/packaging-register-question";
import weeeNumberMissing from "@/lib/site-check/rules/shop/weee-number-missing";
import type { ShopScan } from "@/lib/site-check/shop/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** Invented shops. The products are named in the page heading, the way the rules read them. */

const NO_DUTY_TO_STATE = /angeben|nennen/;
const NO_METHOD = /Alkohol|Ausweis|PostIdent|Altersverifikation/;

const weee = (scan: ShopScan) => runRules([weeeNumberMissing], scan);
const withProduct = (title: string, extra: Parameters<typeof shop>[0] = {}) => shop({ ...extra, product: { title } });

describe("shop-weee-number-missing", () => {
    it("reports a device on offer when no registration number is on the pages that were read", () => {
        const [finding] = weee(withProduct("Smartphone Beispiel X1"));

        expect(finding).toMatchObject({
            kind: "heuristic",
            needsLegalReview: true,
            severity: "medium",
            state: "not-found-by-text-search",
            values: { product: "Smartphone Beispiel X1" },
        });
    });

    it.each([
        "Handy Beispiel 5",
        "Kaffeemaschinen im Set",
        "Elektrischer Wasserkocher 1,7 l",
        "E-Bike City 28 Zoll",
        "Staubsauger Eco",
        "Powerbank 10000 mAh",
        "Tablet 10 Zoll",
    ])("reads %s as a device", (title) => {
        expect(weee(withProduct(title))).toHaveLength(1);
    });

    it.each([
        "Handyhülle Silikon",
        "Laptoptasche 15 Zoll",
        "Staubsaugerbeutel 10 Stück",
        "Kopfhörer-Kissen aus Schaumstoff",
        "Tablet-Hülle mit Ständer",
        "Schutzglas für Smartphone",
        "Tabletten gegen Kalk",
        "Nassrasierer Klinge 5er",
        "Standtrockner Wäsche",
        "Notebook A5 liniert",
        "Kaffee 500 g",
    ])("does not read %s as a device", (title) => {
        expect(weee(withProduct(title))).toStrictEqual([]);
    });

    it("reads the heading, not the page title, which often names the shop", () => {
        expect(
            weee(withProduct("Kaffee 500 g", { product: { documentTitle: "Kaffee 500 g | Shop für Kaffeemaschinen und Staubsauger", title: "Kaffee 500 g" } })),
        ).toStrictEqual([]);
    });

    it("is silent when the number is in the imprint, in any spelling with digits after the word WEEE", () => {
        expect(weee(withProduct("Smartphone X1", { imprintExtra: "WEEE-Reg.-Nr. DE 12345678" }))).toStrictEqual([]);
        expect(weee(withProduct("Smartphone X1", { imprintExtra: "WEEE-Registrierungsnummer: DE12345678" }))).toStrictEqual([]);
        expect(weee(withProduct("Smartphone X1", { imprintExtra: "Registrierung nach ElektroG (WEEE) unter 87654321" }))).toStrictEqual([]);
    });

    it("is silent when the number is on a page of the legal pages that the sample did not bring in", () => {
        const legal = pageAt("/elektrog", "<html><body><p>WEEE-Reg.-Nr. DE 12345678</p></body></html>", { role: "legal" });

        expect(weee(withProduct("Smartphone X1", { extraPages: [legal] }))).toStrictEqual([]);
    });

    it("says not tested when no imprint was found, because a number there would not have been seen", () => {
        expect(weee(withProduct("Smartphone X1", { footerExtra: "", imprintLink: false }))).toMatchObject([
            { state: "not-tested", values: { reason: "no-legal-page" } },
        ]);
    });

    it("says not tested when the imprint is linked and was not read, because a number there would not have been seen", () => {
        const scan = withProduct("Smartphone X1");
        const unread: ShopScan = {
            ...scan,
            http: {
                ...scan.http,
                incomplete: [{ reason: "timeout", role: "legal", url: "https://example.test/impressum" }],
                pages: scan.http.pages.filter((page) => !page.finalUrl.endsWith("/impressum")),
            },
        };

        expect(weee(unread)).toMatchObject([{ state: "not-tested", values: { reason: "timeout" } }]);
    });

    it("does not apply when the owner says no goods are sent or the site is not a shop, and stays silent for a shop without devices", () => {
        expect(weee(withProduct("Smartphone X1", { answers: { physicalGoods: "no" } }))).toMatchObject([
            { state: "not-applicable", values: { reason: "owner-answer" } },
        ]);
        expect(weee(nonShop())).toMatchObject([{ state: "not-applicable", values: { reason: "no-shop" } }]);
        expect(weee(shop())).toStrictEqual([]);
    });

    it("quotes the duty of the manufacturer and does not say the shop is one", () => {
        const { de, en } = weeeNumberMissing.messages;

        expect(de.observation).toContain("muss jeder Hersteller");
        expect(de.observation).toContain("Welche Rolle der Shop hat, kann die Prüfung nicht erkennen");
        expect(en.observation).toContain("every manufacturer must");
        expect(weeeNumberMissing.basis.map((entry) => entry.reference)).toStrictEqual(["ElektroG § 3 Nr. 9", "ElektroG § 6 Abs. 2 und 3"]);
    });
});

describe("shop-packaging-register-question", () => {
    const ask = (scan: ShopScan) => runRules([packagingRegisterQuestion], scan);

    it("asks a shop that ships goods and does not name the register", () => {
        expect(ask(shop({ packagingRegister: false }))).toMatchObject([{ kind: "owner-question", severity: "low", state: "owner-question" }]);
    });

    it("is silent when a page of the legal pages that the sample did not bring in names the register, and does not take a part of a word for it", () => {
        const legal = pageAt("/verpackung", "<html><body><p>Registriert im Verpackungsregister unter DE1234567890123</p></body></html>", { role: "legal" });

        expect(ask(shop({ extraPages: [legal], packagingRegister: false }))).toStrictEqual([]);
        expect(ask(shop({ imprintExtra: "Wir lieben Lucidität und Zsvrx.", packagingRegister: false }))).toHaveLength(1);
    });

    it("is silent when a page names the register, in any spelling of its name", () => {
        expect(ask(shop())).toStrictEqual([]);
        expect(ask(shop({ imprintExtra: "Verpackungsregister DE1234567890123", packagingRegister: false }))).toStrictEqual([]);
    });

    it("does not apply to a shop the owner says sends no goods, and it names no duty to state the number", () => {
        expect(ask(shop({ answers: { physicalGoods: "no" }, packagingRegister: false }))).toMatchObject([{ state: "not-applicable" }]);
        expect(packagingRegisterQuestion.messages.de.observation).not.toMatch(NO_DUTY_TO_STATE);
        expect(packagingRegisterQuestion.messages.de.title).toBe("Frage zur Registrierung im Verpackungsregister LUCID");
    });
});

describe("shop-age-check-question", () => {
    const ask = (scan: ShopScan) => runRules([ageCheckQuestion], scan);

    it.each([
        "Zigaretten Marke Beispiel",
        "Pfeifentabak Vanille 50 g",
        "E-Zigarette Starter-Set",
        "E-Liquid Mango 10 ml",
        "Snus Beispiel",
        "Nikotinbeutel Minze",
        "Shisha Tabak Apfel",
    ])("asks about %s", (title) => {
        expect(ask(withProduct(title))).toMatchObject([{ kind: "owner-question", severity: "medium", state: "owner-question", values: { product: title } }]);
    });

    it.each(["Zigarettenpapier 100 Blatt", "Feuerzeug aus Metall", "Liquid Gold Lippenstift", "Aschenbecher Glas", "Zigarettenetui", "Kaffee 500 g"])(
        "is silent for %s",
        (title) => {
            expect(ask(withProduct(title))).toStrictEqual([]);
        },
    );

    it("does not apply when the owner says no goods are sent, and names no method and no alcohol", () => {
        expect(ask(withProduct("Zigaretten Beispiel", { answers: { physicalGoods: "no" } }))).toMatchObject([{ state: "not-applicable" }]);
        expect(ageCheckQuestion.messages.de.observation).not.toMatch(NO_METHOD);
    });
});
