import { cancellationStep, orderFlow, shop, step, withdrawalStep } from "@/lib/site-check/rules/shop/fixtures";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { FindingState, MessageValues } from "@/lib/site-check/types";

/**
 * One case per shop rule: a shop that triggers it (`positive`), the shop that has everything (`negative`), the state of the
 * first result and the values that must be in it. The registry test checks that every registered rule has a case, and the
 * rule tests run them. Fixtures are in `fixtures.ts`.
 */

interface RuleCase {
    id: string;
    negative: ShopScan;
    /** The state of the only result of the negative case, for a rule that asks every shop it applies to: the negative case is then a shop it does not apply to. */
    negativeState?: FindingState;
    positive: ShopScan;
    state: FindingState;
    /** Values the first result must carry; others may be present. */
    values?: MessageValues;
}

const complete = shop();

/** The order flow without the payment methods, and without the delivery area. */
const withoutPayment = [
    step({ buttons: ["Zur Kasse"], html: "<main><p>Lieferung nur nach Deutschland.</p></main>", path: "/warenkorb" }),
    step({ buttons: ["Zahlungspflichtig bestellen"], html: "<main><p>Zusammenfassung</p></main>", path: "/kasse" }),
];

const withoutDelivery = [
    step({ buttons: ["Zur Kasse"], html: "<main><p>Zahlungsarten PayPal und Rechnung.</p></main>", path: "/warenkorb" }),
    step({ buttons: ["Zahlungspflichtig bestellen"], html: "<main><p>Zusammenfassung</p></main>", path: "/kasse" }),
];

const WEEE_NUMBER = "WEEE-Reg.-Nr. DE 12345678";

const cases: ReadonlyArray<RuleCase> = [
    { id: "shop-withdrawal-page-missing", negative: complete, positive: shop({ withdrawal: false }), state: "not-found-by-text-search", values: { count: 5 } },
    {
        id: "shop-withdrawal-period-missing",
        negative: complete,
        positive: shop({ withdrawal: { period: false } }),
        state: "not-found-by-text-search",
        values: { url: "https://example.test/widerruf" },
    },
    {
        id: "shop-withdrawal-form-missing",
        negative: complete,
        positive: shop({ withdrawal: { form: false } }),
        state: "not-found-by-text-search",
        values: { url: "https://example.test/widerruf" },
    },
    {
        id: "shop-return-cost-question",
        negative: complete,
        positive: shop({ withdrawal: { returnCosts: false } }),
        state: "owner-question",
        values: { url: "https://example.test/widerruf" },
    },
    { id: "shop-withdrawal-function-missing", negative: complete, positive: shop({ functionLink: false }), state: "not-found-by-text-search" },
    {
        id: "shop-withdrawal-function-label-question",
        negative: complete,
        positive: shop({ functionLink: "Widerruf erklären" }),
        state: "owner-question",
        values: { label: "Widerruf erklären" },
    },
    {
        id: "shop-subscription-question",
        negative: shop({ answers: { subscription: "unknown" }, subscriptionText: "Kaffee ab 9,90 €" }),
        positive: shop({ answers: { subscription: "unknown" } }),
        state: "owner-question",
        values: { word: "abo" },
    },
    { id: "shop-cancellation-button-missing", negative: complete, positive: shop({ cancelLink: false }), state: "not-found-by-text-search" },
    {
        id: "shop-cancellation-button-label-question",
        negative: complete,
        positive: shop({ cancelLink: "Kündigen" }),
        state: "owner-question",
        values: { label: "Kündigen" },
    },
    { id: "shop-vat-notice-missing", negative: complete, positive: shop({ product: { vat: false } }), state: "not-found-by-text-search" },
    { id: "shop-shipping-notice-missing", negative: complete, positive: shop({ product: { shipping: false } }), state: "not-found-by-text-search" },
    {
        id: "shop-price-missing-at-product",
        negative: complete,
        positive: shop({ product: { price: false, unit: false } }),
        state: "not-found-by-text-search",
        values: { url: "https://example.test/produkt/kaffee" },
    },
    {
        id: "shop-net-price-shown",
        negative: complete,
        positive: shop({ product: { net: true } }),
        state: "found",
        values: { url: "https://example.test/produkt/kaffee" },
    },
    {
        id: "shop-unit-price-question",
        negative: complete,
        positive: shop({ product: { unit: false } }),
        state: "owner-question",
        values: { quantity: "500 g" },
    },
    {
        id: "shop-lowest-price-missing",
        negative: shop({ product: { lowest: true, reduction: true } }),
        positive: shop({ product: { reduction: true } }),
        state: "not-found-by-text-search",
        values: { quote: "19,90 €" },
    },
    { id: "shop-delivery-time-missing", negative: complete, positive: shop({ product: { delivery: false } }), state: "not-found-by-text-search" },
    { id: "shop-terms-question", negative: complete, positive: shop({ terms: false }), state: "owner-question" },
    { id: "shop-order-button-vague", negative: complete, positive: shop({ checkout: orderFlow("Weiter") }), state: "found", values: { label: "Weiter" } },
    {
        id: "shop-order-button-label-question",
        negative: complete,
        positive: shop({ checkout: orderFlow("Kostenpflichtig bestellen und AGB akzeptieren") }),
        state: "owner-question",
        values: { label: "Kostenpflichtig bestellen und AGB akzeptieren" },
    },
    {
        id: "shop-checkout-payment-missing",
        negative: complete,
        positive: shop({ checkout: withoutPayment }),
        state: "not-found-by-text-search",
        values: { url: "https://example.test/warenkorb" },
    },
    {
        id: "shop-checkout-delivery-missing",
        negative: complete,
        positive: shop({ checkout: withoutDelivery }),
        state: "not-found-by-text-search",
        values: { url: "https://example.test/warenkorb" },
    },
    {
        id: "shop-withdrawal-confirm-question",
        negative: complete,
        positive: shop({ checkout: [...orderFlow(), withdrawalStep("Bestätigen")] }),
        state: "owner-question",
        values: { label: "Bestätigen" },
    },
    {
        id: "shop-cancellation-confirm-question",
        negative: complete,
        positive: shop({ checkout: [...orderFlow(), cancellationStep("Abschicken")] }),
        state: "owner-question",
        values: { label: "Abschicken" },
    },
    {
        id: "shop-weee-number-missing",
        negative: shop({ imprintExtra: WEEE_NUMBER, product: { title: "Kaffeemaschine Aroma 1000" } }),
        positive: shop({ product: { title: "Kaffeemaschine Aroma 1000" } }),
        state: "not-found-by-text-search",
        values: { product: "Kaffeemaschine Aroma 1000", url: "https://example.test/produkt/kaffee" },
    },
    {
        id: "shop-packaging-register-question",
        negative: complete,
        positive: shop({ packagingRegister: false }),
        state: "owner-question",
    },
    {
        id: "shop-age-check-question",
        negative: complete,
        positive: shop({ product: { title: "Zigaretten Marke Beispiel 20 Stück" } }),
        state: "owner-question",
        values: { product: "Zigaretten Marke Beispiel 20 Stück" },
    },
    {
        id: "shop-product-safety-question",
        negative: shop({ answers: { physicalGoods: "no" } }),
        negativeState: "not-applicable",
        positive: complete,
        state: "owner-question",
        values: { count: 1, url: "https://example.test/produkt/kaffee", withManufacturer: 1, withSafety: 1 },
    },
    {
        id: "shop-energy-label-question",
        negative: complete,
        positive: shop({ product: { title: "Leuchtmittel E27 Halogen" } }),
        state: "owner-question",
        values: { count: 1, pages: 1, url: "https://example.test/produkt/kaffee", withEnergy: 0 },
    },
    {
        id: "shop-textile-fibre-question",
        negative: complete,
        positive: shop({ product: { title: "Jeans Slim Fit" } }),
        state: "owner-question",
        values: { count: 1, pages: 1, url: "https://example.test/produkt/kaffee", withComposition: 0, withShare: 0 },
    },
    {
        id: "shop-battery-information-question",
        negative: complete,
        positive: shop({ product: { title: "Batterien AA 24er Pack" } }),
        state: "owner-question",
        values: { count: 1, url: "https://example.test/produkt/kaffee", withInformation: 0 },
    },
];

export type { RuleCase };
export default cases;
