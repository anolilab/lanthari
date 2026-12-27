/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { formatMessage } from "@/lib/site-check/message";
import { anchorOf } from "@/lib/site-check/report/anchor";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import ageCheckQuestion from "@/lib/site-check/rules/shop/age-check-question";
import { html, shop } from "@/lib/site-check/rules/shop/fixtures";
import productSafetyQuestion from "@/lib/site-check/rules/shop/product-safety-question";
import subscriptionQuestion from "@/lib/site-check/rules/shop/subscription-question";
import weeeNumberMissing from "@/lib/site-check/rules/shop/weee-number-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The questions and findings about the shop as a whole name an example page. The address stands in plain text, so the anchor is the rule's id and does not
 * change when a check reads or lists another page first, and the result's `page` names the example, so the service closes it only by a check that read it.
 */

const run = (rule: RuleDefinition<ShopScan>, scan: ShopScan) => runRules([rule], scan);

const productAt = (path: string, title: string) =>
    pageAt(path, html(title, `<main><h1>${title}</h1><p>199,00 €</p><button type="submit">In den Warenkorb</button></main>`), { role: "sample" });

const inputOf = (...pages: ReturnType<typeof pageAt>[]): ShopScan => shop({ product: false, extraPages: pages });

/** The anchor the engine gives the finding, in both languages: the observation with its code spans, as the report prints them. */
const anchorsOf = (rule: RuleDefinition<ShopScan>, findings: ReturnType<typeof run>): string[] => {
    const [first] = findings;

    return (["de", "en"] as const).map((locale) => {
        const observation = formatMessage(rule.messages[locale].observation, first?.values ?? {})
            .map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value))
            .join("");

        return anchorOf(rule.id, observation);
    });
};

const CASES: [RuleDefinition<ShopScan>, (...pages: ReturnType<typeof pageAt>[]) => ShopScan, string, string][] = [
    [productSafetyQuestion, (...pages) => inputOf(...pages), "Kaffee A", "Kaffee Null"],
    [weeeNumberMissing, (...pages) => inputOf(...pages), "Smartphone A", "Smartphone Null"],
    [ageCheckQuestion, (...pages) => inputOf(...pages), "Zigaretten A", "Zigaretten Null"],
];

describe.each(CASES.map((entry) => [entry[0].id, ...entry] as const))("%s", (_id, rule, inputFor, titleA, titleZero) => {
    const a = productAt("/produkt/a", titleA);
    const zero = productAt("/produkt/0", titleZero);

    it("keeps the anchor the rule's id when another product page is read or listed first, and picks the example by address", () => {
        const before = run(rule, inputFor(a));
        const after = run(rule, inputFor(zero, a));
        const reversed = run(rule, inputFor(a, zero));

        expect(before).toHaveLength(1);
        expect(anchorsOf(rule, before)).toStrictEqual([rule.id, rule.id]);
        expect(anchorsOf(rule, after)).toStrictEqual(anchorsOf(rule, before));
        expect(anchorsOf(rule, reversed)).toStrictEqual(anchorsOf(rule, before));
        // The example is the first address in code-point order, whatever order the pages were read in, and the result names that page.
        for (const findings of [after, reversed]) {
            expect(findings[0]?.values.url).toBe("https://example.test/produkt/0");
            expect(findings[0]?.page).toBe("https://example.test/produkt/0");
        }

        expect(before[0]?.page).toBe("https://example.test/produkt/a");
    });
});

describe("shop-weee-number-missing", () => {
    it("names no page on a result that says only that something was not read", () => {
        const [result] = run(weeeNumberMissing, shop({ footerExtra: "", imprintLink: false, product: { title: "Smartphone X1" } }));

        expect(result).toMatchObject({ state: "not-tested" });
        expect(result?.page).toBeUndefined();
    });
});

describe("shop-product-safety-question", () => {
    it("names the first page in address order that shows no word for the manufacturer", () => {
        const withWord = pageAt(
            "/produkt/0",
            html("Tee", '<main><h1>Tee</h1><p>8,90 €</p><p>Hersteller: Beispiel GmbH</p><button type="submit">In den Warenkorb</button></main>'),
            { role: "sample" },
        );
        const without = productAt("/produkt/b", "Kaffee B");
        const findings = run(productSafetyQuestion, inputOf(without, withWord));

        expect(findings[0]?.values).toMatchObject({ count: 2, url: "https://example.test/produkt/b", withManufacturer: 1 });
        expect(findings[0]?.page).toBe("https://example.test/produkt/b");
    });
});

describe("shop-subscription-question", () => {
    const mention = (path: string) => pageAt(path, html("Abo", "<main><h1>Abo</h1><p>Kaffee-Abo ab 9,90 € im Monat</p></main>"), { role: "sample" });
    const unanswered = (...pages: ReturnType<typeof pageAt>[]): ShopScan =>
        shop({ answers: { subscription: "unknown" }, extraPages: pages, subscriptionText: "Kaffee ab 9,90 €" });

    it("keeps the anchor the rule's id when another page that mentions a subscription is read first, and picks the example by address", () => {
        const a = mention("/abo/a");
        const zero = mention("/abo/0");
        const before = run(subscriptionQuestion, unanswered(a));
        const after = run(subscriptionQuestion, unanswered(zero, a));
        const reversed = run(subscriptionQuestion, unanswered(a, zero));

        expect(before).toHaveLength(1);
        expect(anchorsOf(subscriptionQuestion, before)).toStrictEqual([subscriptionQuestion.id, subscriptionQuestion.id]);
        expect(anchorsOf(subscriptionQuestion, after)).toStrictEqual(anchorsOf(subscriptionQuestion, before));
        expect(anchorsOf(subscriptionQuestion, reversed)).toStrictEqual(anchorsOf(subscriptionQuestion, before));
        expect(after[0]?.page).toBe("https://example.test/abo/0");
        expect(reversed[0]?.page).toBe("https://example.test/abo/0");
    });
});
