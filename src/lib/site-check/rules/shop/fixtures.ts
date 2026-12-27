/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { pageAt, scan as httpScan } from "@/lib/site-check/rules/seo/fixtures";
import type { ShopAnswers, ShopScan } from "@/lib/site-check/shop/types";
import type { CapturedButton, PageSnapshot } from "@/lib/site-check/snapshot";
import { makeSnapshot } from "@/lib/site-check/snapshot-fixture";

/**
 * Synthetic shops for the shop rule tests. Every host is `example.test` and every text is invented. `shop()` builds a
 * shop that has everything the rules look for; an option takes one item away or changes it, so a test breaks one thing
 * at a time. `nonShop()` is a brochure site with prices, and `shop({ checkout: "none" })` a shop without a checkout.
 */

/** The answers of an owner who sells goods and a subscription to consumers, with a checkout the check may read. */
const FULL_ANSWERS: ShopAnswers = {
    audience: "consumers",
    concludesOnline: "yes",
    digitalContent: "no",
    physicalGoods: "yes",
    reductions: "yes",
    services: "no",
    subscription: "yes",
    unitPrices: "yes",
};

interface ProductOptions {
    addToCart: boolean;
    /** The delivery time, on the product page and on the shipping page. */
    delivery: boolean;
    /** The page title when it differs from the heading, as a shop name in the title does. */
    documentTitle?: string;
    /** The statement of the lowest price of the last 30 days. */
    lowest: boolean;
    /** The manufacturer with name and address and a safety notice, as the product safety rule looks for them. */
    manufacturer: boolean;
    net: boolean;
    price: string | false;
    reduction: boolean;
    /** The notice about shipping costs, on the product page. */
    shipping: boolean;
    title: string;
    unit: boolean;
    vat: boolean;
}

interface WithdrawalOptions {
    form: boolean;
    period: boolean;
    returnCosts: boolean;
}

interface Options {
    answers?: Partial<ShopAnswers>;
    /** The label of the cancellation link in the footer; `false` leaves it out. */
    cancelLink?: string | false;
    /** The snapshots of the checkout. `none` leaves them out; a list replaces them. */
    checkout?: PageSnapshot[] | "none";
    /** Pages added to the scan, for example a page behind a redirect. */
    extraPages?: PageResponse[];
    /** Markup added at the start of the footer, for example another link. */
    footerExtra?: string;
    /** The label of the withdrawal function link in the footer; `false` leaves it out. */
    functionLink?: string | false;
    /** Text added to the imprint, for example a registration number. */
    imprintExtra?: string;
    /** Whether the footer links to the imprint; the page exists either way. */
    imprintLink?: boolean;
    /** Whether the imprint names the packaging register; a complete shop does. */
    packagingRegister?: boolean;
    product?: Partial<ProductOptions> | false;
    startPage?: Partial<PageResponse>;
    /** The sentence on the start page that mentions a subscription; a test replaces it, for example with a newsletter. */
    subscriptionText?: string;
    /** Whether the footer links to terms; the page is read either way when linked. */
    terms?: boolean;
    withdrawal?: Partial<WithdrawalOptions> | false;
    /** Whether the footer has a link to the withdrawal page; by default it has one when the page exists. */
    withdrawalLink?: boolean;
}

const html = (title: string, body: string): string => `<!doctype html><html lang="de"><head><title>${title}</title></head><body>${body}</body></html>`;

const productBody = (options: ProductOptions): string => {
    const struck = options.reduction ? "<del>19,90 €</del> " : "";

    return [
        `<h1>${options.title}</h1>`,
        options.price === false ? "" : `<p>${struck}${options.price}</p>`,
        options.vat ? "<p>inkl. 19 % MwSt.</p>" : "",
        options.net ? "<p>zzgl. MwSt.</p>" : "",
        options.shipping ? "<p>zzgl. Versandkosten</p>" : "",
        options.unit ? "<p>25,80 € / kg</p>" : "",
        options.delivery ? "<p>Lieferzeit 2 bis 3 Werktage</p>" : "",
        options.lowest ? "<p>Niedrigster Preis der letzten 30 Tage 14,90 €</p>" : "",
        options.manufacturer
            ? "<p>Hersteller: Beispiel Rösterei GmbH, Musterweg 1, 12345 Musterstadt</p><p>Sicherheitshinweis: Nicht für Kinder unter 3 Jahren geeignet.</p>"
            : "",
        options.addToCart ? '<button type="submit">In den Warenkorb</button>' : "",
    ].join("");
};

const withdrawalBody = (options: WithdrawalOptions): string =>
    [
        "<h1>Widerrufsbelehrung</h1>",
        // Both variants say "diesen Vertrag widerrufen" in running text, which is not a control.
        options.period
            ? "<p>Der Kunde kann diesen Vertrag widerrufen, binnen vierzehn Tagen ohne Angabe von Gründen.</p>"
            : "<p>Der Kunde kann diesen Vertrag widerrufen.</p>",
        options.returnCosts ? "<p>Die unmittelbaren Kosten der Rücksendung der Waren trägt der Kunde.</p>" : "",
        options.form
            ? "<h2>Muster-Widerrufsformular</h2><p>Hiermit widerrufe(n) ich/wir den abgeschlossenen Vertrag über den Kauf der folgenden Waren.</p>"
            : "",
    ].join("");

const button = (text: string): CapturedButton => {
    return {
        background: "rgb(0, 0, 0)",
        bounds: { height: 40, width: 160, x: 0, y: 0 },
        color: "rgb(255, 255, 255)",
        fontSize: 16,
        fontWeight: 400,
        isInViewport: true,
        text,
    };
};

interface StepOptions {
    buttons?: string[];
    headings?: string[];
    html?: string;
    path: string;
}

/** One snapshot of a step of the checkout or of a function, with the buttons and headings a test names. */
const step = (options: StepOptions): PageSnapshot =>
    makeSnapshot({
        buttons: (options.buttons ?? []).map((text) => button(text)),
        headings: (options.headings ?? []).map((text) => {
            return { level: 1, text };
        }),
        html: html("Schritt", options.html ?? "<main></main>"),
        url: `https://example.test${options.path}`,
    });

/** The cart and the last step of an order process that names payment methods and delivery, with the statute's button label. */
const orderFlow = (label = "Zahlungspflichtig bestellen"): PageSnapshot[] => [
    step({
        buttons: ["Zur Kasse"],
        headings: ["Warenkorb"],
        html: "<main><h1>Warenkorb</h1><p>Zahlungsarten PayPal und Rechnung. Lieferung nur nach Deutschland.</p></main>",
        path: "/warenkorb",
    }),
    step({ buttons: ["Zurück", label], headings: ["Kasse"], html: "<main><h1>Kasse</h1><p>Zusammenfassung der Bestellung</p></main>", path: "/kasse" }),
];

const withdrawalStep = (label = "Widerruf bestätigen"): PageSnapshot => step({ buttons: [label], headings: ["Vertrag widerrufen"], path: "/konto/widerruf" });

const cancellationStep = (label = "Jetzt kündigen"): PageSnapshot => step({ buttons: [label], headings: ["Verträge hier kündigen"], path: "/konto/kuendigen" });

const checkoutWith = (...snapshots: PageSnapshot[]): PageSnapshot[] => [...orderFlow(), ...snapshots];

/** The default checkout: an order flow plus the withdrawal and cancellation steps, each as the statute words it. */
const fullCheckout = (): PageSnapshot[] => [...orderFlow(), withdrawalStep(), cancellationStep()];

const shop = (options: Options = {}): ShopScan => {
    const product: ProductOptions | false =
        options.product === false
            ? false
            : {
                  addToCart: true,
                  delivery: true,
                  lowest: false,
                  manufacturer: true,
                  net: false,
                  price: "12,90 €",
                  reduction: false,
                  shipping: true,
                  title: "Kaffee 500 g",
                  unit: true,
                  vat: true,
                  ...options.product,
              };
    const withdrawal: WithdrawalOptions | false = options.withdrawal === false ? false : { form: true, period: true, returnCosts: true, ...options.withdrawal };
    const functionLink = options.functionLink ?? "Vertrag widerrufen";
    const cancelLink = options.cancelLink ?? "Verträge hier kündigen";
    const footer = [
        options.footerExtra ?? "",
        options.imprintLink === false ? "" : '<a href="/impressum">Impressum</a>',
        options.terms === false ? "" : '<a href="/agb">AGB</a>',
        (options.withdrawalLink ?? withdrawal !== false) ? '<a href="/widerruf">Widerrufsbelehrung</a>' : "",
        '<a href="/versand">Versand und Zahlung</a>',
        functionLink === false ? "" : `<a href="/konto/widerruf">${functionLink}</a>`,
        cancelLink === false ? "" : `<a href="/konto/kuendigen">${cancelLink}</a>`,
    ].join("");
    const start = pageAt(
        "/",
        html(
            "Beispiel Shop",
            `<header><nav><a href="/warenkorb">Warenkorb</a></nav></header><main><h1>Beispiel Shop</h1><p>${options.subscriptionText ?? "Kaffee-Abo ab 9,90 € im Monat"}</p><a href="/produkt/kaffee">Kaffee</a><button type="submit">In den Warenkorb</button></main><footer>${footer}</footer>`,
        ),
        options.startPage,
    );
    const shipping = pageAt(
        "/versand",
        html(
            "Versand und Zahlung",
            `<h1>Versand und Zahlung</h1><p>Zahlung per PayPal oder Rechnung.</p>${product !== false && product.delivery ? "<p>Lieferzeit 2 bis 3 Werktage</p>" : ""}`,
        ),
    );
    const pages = [
        start,
        shipping,
        pageAt(
            "/impressum",
            html(
                "Impressum",
                `<h1>Impressum</h1><p>Beispiel GmbH, Musterweg 1, 12345 Musterstadt. USt-IdNr. nach § 27a UStG: DE246813570</p><p>${options.packagingRegister === false ? "" : "Registriert im Verpackungsregister LUCID, Registrierungsnummer DE2468135700123."}</p><p>${options.imprintExtra ?? ""}</p>`,
            ),
        ),
        ...(options.terms === false
            ? []
            : [pageAt("/agb", html("AGB", "<h1>Allgemeine Geschäftsbedingungen</h1><p>Diese Bedingungen gelten für alle Bestellungen.</p>"))]),
        ...(withdrawal === false ? [] : [pageAt("/widerruf", html("Widerruf", withdrawalBody(withdrawal)))]),
        ...(product === false ? [] : [pageAt("/produkt/kaffee", html(product.documentTitle ?? product.title, productBody(product)))]),
        ...(options.extraPages ?? []),
    ];
    const checkout = options.checkout === "none" ? undefined : (options.checkout ?? fullCheckout());

    return { answers: { ...FULL_ANSWERS, ...options.answers }, checkout, http: httpScan(pages) };
};

/** A brochure site of a service business: prices, no cart, no shop system. */
const nonShop = (answers: Partial<ShopAnswers> = {}): ShopScan => {
    const http: HttpScan = httpScan([
        pageAt(
            "/",
            html(
                "Beispiel Agentur",
                '<main><h1>Beispiel Agentur</h1><p>Unser Stundensatz beträgt 90,00 € pro Stunde. Wir bauen Shops mit Shopware und WooCommerce.</p><a href="/leistungen">Leistungen</a></main><footer><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a></footer>',
            ),
        ),
    ]);

    return { answers: { ...FULL_ANSWERS, concludesOnline: "unknown", ...answers }, checkout: undefined, http };
};

export type { Options, ProductOptions, WithdrawalOptions };
export { button, cancellationStep, checkoutWith, FULL_ANSWERS, fullCheckout, html, nonShop, orderFlow, shop, step, withdrawalStep };
