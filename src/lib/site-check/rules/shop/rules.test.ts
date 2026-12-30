/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { page, pageAt, scan as httpScan } from "@/lib/site-check/rules/seo/fixtures";
import allCases from "@/lib/site-check/rules/shop/cases";
import { cancellationStep, checkoutWith, html, nonShop, orderFlow, shop, step } from "@/lib/site-check/rules/shop/fixtures";
import registeredShopRules from "@/lib/site-check/rules/shop/registry";
import { makeSnapshot } from "@/lib/site-check/snapshot-fixture";
import type { Finding } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * The rules every site is measured by, apart from the product safety question. The Swiss rule (`onlyIn`) runs only for a Swiss site with its country's rules on
 * and is held to its own tests in `switzerland.test.ts`. The question asks every shop that ships goods, so a shop with everything still gets it: it is held to
 * its own tests in `product-safety.test.ts`, and the tests here that expect a shop to get no result leave it out.
 */
const ALWAYS_ASKS = "shop-product-safety-question";
const shopRules = registeredShopRules.filter((rule) => rule.onlyIn === undefined && rule.id !== ALWAYS_ASKS);
const cases = allCases.filter((entry) => entry.id !== ALWAYS_ASKS);

/** The rules that read a checkout, in the order of the registry. */
const CHECKOUT_RULES = [
    "shop-order-button-vague",
    "shop-order-button-label-question",
    "shop-checkout-payment-missing",
    "shop-checkout-delivery-missing",
    "shop-withdrawal-confirm-question",
    "shop-cancellation-confirm-question",
];

const byRule = (findings: Finding[], id: string): Finding[] => findings.filter((finding) => finding.ruleId === id);

const stateOf = (findings: Finding[]): [string, string, string | undefined][] =>
    findings.map((finding) => [finding.ruleId, finding.state, typeof finding.values.reason === "string" ? finding.values.reason : undefined]);

describe("a shop with everything", () => {
    it("gets no result from any rule", () => {
        expect(runRules(shopRules, shop())).toStrictEqual([]);
    });
});

describe("a shop that is missing one item", () => {
    it.each(cases)("$id reports it, and only its own rule does", ({ id, positive, state, values }) => {
        const findings = runRules(shopRules, positive);
        const own = byRule(findings, id);

        expect(own.length).toBeGreaterThan(0);
        expect(own[0]).toMatchObject({ group: "shop", ruleId: id, state });
        expect(own[0]?.values).toMatchObject(values ?? {});
        // The rules are independent: a case does not set off a rule it is not about.
        expect(
            findings
                .filter((finding) => finding.state !== "not-tested" && finding.state !== "not-applicable" && finding.ruleId !== id)
                .map((finding) => finding.ruleId),
        ).toStrictEqual([]);
    });
});

describe("a site that does not look like a shop", () => {
    it("gives every rule not-applicable with the reason no-shop, although it shows prices", () => {
        const findings = runRules(shopRules, nonShop());

        expect(findings).toHaveLength(shopRules.length);
        expect(findings.every((finding) => finding.state === "not-applicable" && finding.values.reason === "no-shop")).toBe(true);
    });

    it("runs the rules when the owner says contracts are concluded online", () => {
        const findings = runRules(shopRules, nonShop({ concludesOnline: "yes" }));

        expect(byRule(findings, "shop-withdrawal-page-missing")[0]?.state).toBe("not-found-by-text-search");
    });
});

describe("a shop without a checkout", () => {
    const findings = runRules(shopRules, shop({ checkout: "none" }));

    it("leaves the rules on public pages as they are", () => {
        expect(findings.filter((finding) => !CHECKOUT_RULES.includes(finding.ruleId))).toStrictEqual([]);
    });

    it("reports the checkout rules as not tested with the reason that no checkout was captured, never as clean", () => {
        expect(stateOf(findings)).toStrictEqual(CHECKOUT_RULES.map((id) => [id, "not-tested", "no-checkout-capture"]));
    });

    it("treats a checkout of only bot challenges or error pages as none", () => {
        const blocked = [makeSnapshot({ challengePage: true }), makeSnapshot({ status: 503, url: "https://example.test/kasse" })];

        expect(stateOf(runRules(shopRules, shop({ checkout: blocked }))).filter(([id]) => id === "shop-order-button-vague")).toStrictEqual([
            ["shop-order-button-vague", "not-tested", "no-checkout"],
        ]);
    });
});

describe("the order button", () => {
    it("is not tested when no button of the last step looks like an order button", () => {
        const flow = [
            step({ buttons: ["Zur Kasse"], html: "<main><p>Zahlungsarten PayPal. Lieferung nur nach Deutschland.</p></main>", path: "/warenkorb" }),
            step({ buttons: ["Hilfe"], path: "/kasse" }),
        ];

        expect(stateOf(runRules(shopRules, shop({ checkout: flow }))).filter(([id]) => id.startsWith("shop-order-button"))).toStrictEqual([
            ["shop-order-button-vague", "not-tested", "no-order-button"],
            ["shop-order-button-label-question", "not-tested", "no-order-button"],
        ]);
    });

    it("reads the last step of the flow, not the withdrawal or cancellation steps that follow it", () => {
        expect(runRules(shopRules, shop({ checkout: [...orderFlow("Weiter"), cancellationStep()] })).map((finding) => finding.ruleId)).toContain(
            "shop-order-button-vague",
        );
    });

    it("does not take Weiter einkaufen for the order button", () => {
        const flow = checkoutWith(step({ buttons: ["Weiter einkaufen", "Zahlungspflichtig bestellen"], path: "/kasse2" }));

        expect(byRule(runRules(shopRules, shop({ checkout: flow })), "shop-order-button-vague")).toStrictEqual([]);
    });

    it("counts only the statute's words as a match and flags the vague labels the note names", () => {
        for (const label of ["Bestellen", "Jetzt kaufen", "Weiter"]) {
            expect(byRule(runRules(shopRules, shop({ checkout: orderFlow(label) })), "shop-order-button-vague"), label).toHaveLength(1);
        }

        // Equivalent wording is not whitelisted: it is a question for the owner.
        expect(byRule(runRules(shopRules, shop({ checkout: orderFlow("Kaufen und zahlen") })), "shop-order-button-label-question")).toHaveLength(1);
        expect(byRule(runRules(shopRules, shop({ checkout: orderFlow("Zahlungspflichtig bestellen »") })), "shop-order-button-label-question")).toStrictEqual(
            [],
        );
    });
});

describe("the withdrawal function", () => {
    it("is not found when the words appear only in running text, which is not a control", () => {
        // The withdrawal page says "diesen Vertrag widerrufen" in a sentence; the footer has no such link or button.
        const findings = runRules(shopRules, shop({ functionLink: false }));

        expect(byRule(findings, "shop-withdrawal-function-missing")).toHaveLength(1);
        expect(byRule(findings, "shop-withdrawal-function-label-question")).toStrictEqual([]);
    });

    it("is not replaced by a link to the withdrawal information", () => {
        expect(byRule(runRules(shopRules, shop({ functionLink: "Widerrufsbelehrung" })), "shop-withdrawal-function-missing")).toHaveLength(1);
    });

    it("is found as a button too", () => {
        const start = pageAt(
            "/",
            html(
                "Shop",
                '<header><a href="/warenkorb">Warenkorb</a></header><main><button>In den Warenkorb</button><p>12,90 €</p><button>Vertrag widerrufen</button></main><footer><a href="/impressum">Impressum</a></footer>',
            ),
        );
        const findings = runRules(shopRules, { ...shop({ checkout: "none" }), http: httpScan([start]) });

        expect(byRule(findings, "shop-withdrawal-function-missing")).toStrictEqual([]);
        expect(byRule(findings, "shop-withdrawal-function-label-question")).toStrictEqual([]);
    });

    it("is not applicable when the owner says no contract is concluded online", () => {
        expect(
            stateOf(byRule(runRules(shopRules, shop({ answers: { concludesOnline: "no" }, functionLink: false })), "shop-withdrawal-function-missing")),
        ).toStrictEqual([["shop-withdrawal-function-missing", "not-applicable", "owner-answer"]]);
    });
});

describe("the withdrawal information", () => {
    it("is found on a page that one combined link points to, in a shop whose terms and withdrawal share a page", () => {
        const combined = pageAt(
            "/agb-widerruf",
            html(
                "AGB und Widerruf",
                "<h1>Allgemeine Geschäftsbedingungen und Widerruf</h1><p>Der Kunde kann diesen Vertrag widerrufen, binnen vierzehn Tagen.</p><p>Muster-Widerrufsformular, Kosten der Rücksendung trägt der Kunde.</p>",
            ),
        );
        const findings = runRules(
            shopRules,
            shop({ extraPages: [combined], footerExtra: '<a href="/agb-widerruf">AGB und Widerruf</a>', terms: false, withdrawal: false }),
        );

        for (const id of [
            "shop-withdrawal-page-missing",
            "shop-withdrawal-period-missing",
            "shop-withdrawal-form-missing",
            "shop-return-cost-question",
            "shop-terms-question",
        ]) {
            expect(byRule(findings, id), id).toStrictEqual([]);
        }
    });

    it("is read on a page that redirected, found by the address that was linked", () => {
        const moved = pageAt("/widerruf-neu", html("Widerruf", "<h1>Widerrufsbelehrung</h1><p>Kosten der Rücksendung, Muster-Widerrufsformular.</p>"), {
            url: "https://example.test/widerruf",
        });
        const findings = runRules(shopRules, shop({ extraPages: [moved], withdrawal: false, withdrawalLink: true }));

        expect(byRule(findings, "shop-withdrawal-page-missing")).toStrictEqual([]);
        expect(byRule(findings, "shop-withdrawal-period-missing")).toHaveLength(1);
        expect(byRule(findings, "shop-withdrawal-form-missing")).toStrictEqual([]);
    });

    it("is not tested when its page is linked but was not read", () => {
        const findings = runRules(shopRules, shop({ withdrawal: false, withdrawalLink: true }));

        expect(stateOf(findings).filter(([id]) => id === "shop-withdrawal-period-missing")).toStrictEqual([
            ["shop-withdrawal-period-missing", "not-tested", "no-legal-page"],
        ]);
        expect(byRule(findings, "shop-withdrawal-page-missing")).toStrictEqual([]);
    });

    it("is not tested for the reason the loader recorded when its page did not finish loading", () => {
        const base = shop({ withdrawal: false, withdrawalLink: true });
        const findings = runRules(shopRules, {
            ...base,
            http: { ...base.http, incomplete: [{ reason: "timeout", role: "navigation", url: "https://example.test/widerruf" }] },
        });

        expect(stateOf(findings).filter(([id]) => id === "shop-withdrawal-period-missing")).toStrictEqual([
            ["shop-withdrawal-period-missing", "not-tested", "timeout"],
        ]);
    });
});

describe("what could not be read", () => {
    it("turns a missing item into not-tested when a page was cut at the size limit", () => {
        const base = shop({ product: { delivery: false } });
        const cut = { ...base, http: { ...base.http, pages: [...base.http.pages, pageAt("/lang", html("Lang", "<p>x</p>"), { truncated: true })] } };

        expect(stateOf(byRule(runRules(shopRules, cut), "shop-delivery-time-missing"))).toStrictEqual([
            ["shop-delivery-time-missing", "not-tested", "truncated"],
        ]);
    });

    it("turns a missing item into not-tested when a request did not finish", () => {
        const base = shop({ product: { vat: false } });
        const findings = runRules(shopRules, {
            ...base,
            http: { ...base.http, incomplete: [{ reason: "timeout", role: "navigation", url: "https://example.test/x" }] },
        });

        expect(stateOf(byRule(findings, "shop-vat-notice-missing"))).toStrictEqual([["shop-vat-notice-missing", "not-tested", "timeout"]]);
    });

    it("is not tested at all when the start page did not answer", () => {
        const base = shop();
        const down = { ...base, http: httpScan([page("", { role: "start", status: 503 })]) };
        const findings = runRules(shopRules, down);

        expect(findings).toHaveLength(shopRules.length);
        expect(findings.every((finding) => finding.state === "not-tested" && finding.values.reason === "start-page")).toBe(true);
    });

    it("reports a price rule as not tested when no page with a price was read", () => {
        const noPrices = {
            ...shop({ answers: { concludesOnline: "yes" }, product: false }),
            http: httpScan([pageAt("/", html("Shop", '<a href="/impressum">Impressum</a>'))]),
        };

        expect(stateOf(byRule(runRules(shopRules, noPrices), "shop-vat-notice-missing"))).toStrictEqual([
            ["shop-vat-notice-missing", "not-tested", "no-product-page"],
        ]);
    });
});

describe("what the owner answered", () => {
    it("takes the consumer rules out for a shop for businesses only, and keeps the rule on terms", () => {
        const findings = runRules(shopRules, shop({ answers: { audience: "businesses" }, terms: false }));
        const terms = byRule(findings, "shop-terms-question");

        expect(terms[0]?.state).toBe("owner-question");
        expect(
            findings
                .filter((finding) => finding.ruleId !== "shop-terms-question")
                .every((finding) => finding.state === "not-applicable" && finding.values.reason === "owner-answer"),
        ).toBe(true);
    });

    it("keeps the consumer rules for a mixed shop", () => {
        expect(byRule(runRules(shopRules, shop({ answers: { audience: "both" }, withdrawal: false })), "shop-withdrawal-page-missing")).toHaveLength(1);
    });

    it("skips the rules about goods for a shop that sells no goods", () => {
        const findings = runRules(shopRules, shop({ answers: { physicalGoods: "no" }, product: { delivery: false, shipping: false } }));

        expect(byRule(findings, "shop-delivery-time-missing")[0]?.values.reason).toBe("owner-answer");
        expect(byRule(findings, "shop-shipping-notice-missing")[0]?.values.reason).toBe("owner-answer");
        expect(byRule(findings, "shop-return-cost-question")[0]?.values.reason).toBe("owner-answer");
    });

    it("skips the unit price and reduction rules on the owner's no", () => {
        const findings = runRules(shopRules, shop({ answers: { reductions: "no", unitPrices: "no" }, product: { reduction: true, unit: false } }));

        expect(byRule(findings, "shop-unit-price-question")[0]?.state).toBe("not-applicable");
        expect(byRule(findings, "shop-lowest-price-missing")[0]?.state).toBe("not-applicable");
    });
});

describe("the cancellation rules", () => {
    const withAnswer = (subscription: "no" | "unknown" | "yes", subscriptionText = "Kaffee-Abo ab 9,90 € im Monat") =>
        shop({ answers: { subscription }, cancelLink: false, subscriptionText });

    it("wait for the owner's yes: a mention of a subscription on the pages is not enough", () => {
        expect(stateOf(byRule(runRules(shopRules, withAnswer("unknown")), "shop-cancellation-button-missing"))).toStrictEqual([
            ["shop-cancellation-button-missing", "not-applicable", "no-subscription"],
        ]);
    });

    it("do not apply when the owner says there is no subscription", () => {
        expect(stateOf(byRule(runRules(shopRules, withAnswer("no")), "shop-cancellation-button-missing"))).toStrictEqual([
            ["shop-cancellation-button-missing", "not-applicable", "owner-answer"],
        ]);
    });

    it("apply when the owner confirms a subscription the pages do not show", () => {
        expect(byRule(runRules(shopRules, withAnswer("yes", "Kaffee ab 9,90 €")), "shop-cancellation-button-missing")[0]?.state).toBe(
            "not-found-by-text-search",
        );
    });

    it("ask the owner about a mention of a subscription, once, and only while the question is open", () => {
        expect(byRule(runRules(shopRules, withAnswer("unknown")), "shop-subscription-question")).toHaveLength(1);
        expect(byRule(runRules(shopRules, withAnswer("yes")), "shop-subscription-question")).toStrictEqual([]);
    });

    it("do not take a newsletter for a subscription", () => {
        expect(byRule(runRules(shopRules, withAnswer("unknown", "Newsletter abonnieren und sparen")), "shop-subscription-question")).toStrictEqual([]);
        expect(byRule(runRules(shopRules, withAnswer("unknown", "Jetzt unseren Newsletter abonnieren")), "shop-subscription-question")).toStrictEqual([]);
    });

    it("do not take erkundigen or fachkundig for cancelling", () => {
        const findings = runRules(shopRules, shop({ cancelLink: "Erkundigen Sie sich bei fachkundigem Personal" }));

        expect(byRule(findings, "shop-cancellation-button-missing")).toHaveLength(1);
        expect(byRule(findings, "shop-cancellation-button-label-question")).toStrictEqual([]);
    });

    it("read the cancellation page of the checkout set and report a set without it as not tested", () => {
        const findings = runRules(shopRules, shop({ checkout: orderFlow() }));

        expect(stateOf(byRule(findings, "shop-cancellation-confirm-question"))).toStrictEqual([
            ["shop-cancellation-confirm-question", "not-tested", "no-legal-page"],
        ]);
        expect(stateOf(byRule(findings, "shop-withdrawal-confirm-question"))).toStrictEqual([
            ["shop-withdrawal-confirm-question", "not-tested", "no-legal-page"],
        ]);
    });
});

describe("words that mean something else on a real site", () => {
    const privacy = pageAt(
        "/datenschutz",
        html("Datenschutz", "<h1>Datenschutz</h1><p>Widerrufsrecht: Eine erteilte Einwilligung kann jederzeit widerrufen werden.</p>"),
    );

    it("do not take the right to withdraw consent on a privacy page for the withdrawal information", () => {
        const findings = runRules(shopRules, shop({ extraPages: [privacy], footerExtra: '<a href="/datenschutz">Datenschutz</a>', withdrawal: false }));

        expect(byRule(findings, "shop-withdrawal-page-missing")).toHaveLength(1);
        expect(byRule(findings, "shop-withdrawal-period-missing")).toStrictEqual([]);
    });

    it("do not take a link that withdraws consent for the withdrawal function or the withdrawal page", () => {
        const consent = '<a href="/cookies/einstellungen">Cookie-Einwilligung widerrufen</a>';
        const findings = runRules(shopRules, shop({ footerExtra: consent, functionLink: false, withdrawal: false }));

        expect(byRule(findings, "shop-withdrawal-function-missing")).toHaveLength(1);
        expect(byRule(findings, "shop-withdrawal-function-label-question")).toStrictEqual([]);
        expect(byRule(findings, "shop-withdrawal-page-missing")).toHaveLength(1);
    });

    it("do not take a shop system named in a sentence for a shop", () => {
        expect(runRules(shopRules, nonShop()).every((finding) => finding.values.reason === "no-shop")).toBe(true);
    });

    it("do not take the UStG in the imprint for a notice that prices include VAT", () => {
        expect(byRule(runRules(shopRules, shop({ product: { vat: false } })), "shop-vat-notice-missing")).toHaveLength(1);
    });

    it("do not take Rechnungsadresse for a payment method, or a delivery time for a delivery restriction", () => {
        const flow = [
            step({
                buttons: ["Zur Kasse"],
                html: "<main><p>Rechnungsadresse eingeben.</p><p>Lieferung in 2 bis 3 Werktagen. Versand nach Zahlungseingang.</p></main>",
                path: "/warenkorb",
            }),
            step({ buttons: ["Zahlungspflichtig bestellen"], path: "/kasse" }),
        ];
        const findings = runRules(shopRules, shop({ checkout: flow }));

        expect(byRule(findings, "shop-checkout-payment-missing")).toHaveLength(1);
        expect(byRule(findings, "shop-checkout-delivery-missing")).toHaveLength(1);
    });

    it("read Kauf abschließen and Jetzt bezahlen as order buttons, and English labels as a question", () => {
        for (const label of ["Kauf abschließen", "Jetzt bezahlen", "Buy now"]) {
            const findings = runRules(shopRules, shop({ checkout: orderFlow(label) }));

            expect(byRule(findings, "shop-order-button-label-question"), label).toHaveLength(1);
            expect(byRule(findings, "shop-order-button-vague"), label).toStrictEqual([]);
        }
    });

    it("keep a last checkout step in the flow although a heading says Widerruf", () => {
        const flow = [...orderFlow().slice(0, 1), step({ buttons: ["Weiter"], headings: ["Widerruf"], path: "/kasse" })];

        expect(byRule(runRules(shopRules, shop({ checkout: flow })), "shop-order-button-vague")).toHaveLength(1);
    });
});

describe("the price rules", () => {
    it("do not take a start page with a price list and no cart for a shop", () => {
        expect(runRules(shopRules, nonShop({ unitPrices: "yes" })).every((finding) => finding.state === "not-applicable")).toBe(true);
    });

    it("keeps a quote from the site short", () => {
        const long = `statt 19,90 € ${"x".repeat(500)}`;
        const findings = runRules(
            shopRules,
            shop({
                product: { reduction: false },
                startPage: {
                    body: html(
                        "Shop",
                        `<a href="/warenkorb">Warenkorb</a><button>In den Warenkorb</button><p>12,90 € ${long}</p><footer><a href="/impressum">Impressum</a></footer>`,
                    ),
                },
            }),
        );
        const quote = byRule(findings, "shop-lowest-price-missing")[0]?.values.quote;

        expect(String(quote).length).toBeLessThanOrEqual(200);
    });

    it("reads a price drawn as a struck-through element, and the 30-day statement next to it clears it", () => {
        expect(byRule(runRules(shopRules, shop({ product: { reduction: true } })), "shop-lowest-price-missing")).toHaveLength(1);
        expect(byRule(runRules(shopRules, shop({ product: { lowest: true, reduction: true } })), "shop-lowest-price-missing")).toStrictEqual([]);
    });
});
