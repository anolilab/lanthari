import { gate } from "@/lib/site-check/rules/shop/gate";
import { pangv, question, STEP, withGaps } from "@/lib/site-check/rules/shop/shared";
import { QUANTITY, UNIT_PRICE } from "@/lib/site-check/shop/patterns";
import { hasPrice, isProductView, shopSiteOf } from "@/lib/site-check/shop/site";
import { fold } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH11. PAngV § 4 Abs. 1 and § 5: goods sold by weight, volume, length or area need a unit price next to the
 * total price, unless an exception of § 4 Abs. 3 applies (small quantities, goods that are part of a service, and
 * others). Which exception applies depends on the product, so this is a question. Only the title and the first heading
 * are read for a quantity.
 */

const FIRST_H1 = /<h1\b[^>]{0,300}>([^<]{0,200})/i;

const unitPriceQuestion: RuleDefinition<ShopScan> = {
    basis: [pangv("4", "§ 4 Abs. 1 und 3"), pangv("5", "§ 5 Abs. 1")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["unitPrices", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        return withGaps(
            site,
            site.views.flatMap((view) => {
                const heading = `${view.parsed.title ?? ""} ${FIRST_H1.exec(view.page.body)?.[1] ?? ""}`;
                const quantity = QUANTITY.exec(fold(heading))?.[0];

                return quantity !== undefined && isProductView(view) && hasPrice(view) && !UNIT_PRICE.test(view.folded)
                    ? [question({ quantity, url: view.page.finalUrl })]
                    : [];
            }),
        );
    },
    fix: {
        change: {
            de: "Bei Waren, die nach Gewicht, Volumen, Länge oder Fläche verkauft werden, neben dem Gesamtpreis im Seitentext einen Grundpreis angeben, etwa je Kilogramm oder je Liter. Trifft eine Ausnahme zu, ist nichts zu ändern. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "For goods sold by weight, volume, length or area, state a unit price next to the total price in the page text, such as per kilogram or per litre. If an exception applies, nothing needs to change. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Neben dem Gesamtpreis der Ware steht im sichtbaren Text ein Grundpreis, oder es ist geklärt, dass eine Ausnahme zutrifft.",
            en: "Next to the total price of the goods, the visible text shows a unit price, or it is established that an exception applies.",
        },
    },
    group: "shop",
    id: "shop-unit-price-question",
    kind: "owner-question",
    messages: {
        de: {
            observation: "Auf `{url}` nennt der Titel die Menge „{quantity}“, aber neben dem Preis steht kein Grundpreis, etwa je Kilogramm oder je Liter.",
            recommendation:
                "Waren, die nach Gewicht, Volumen, Länge oder Fläche verkauft werden, brauchen neben dem Gesamtpreis einen Grundpreis, wenn keine Ausnahme zutrifft. Trifft hier eine Ausnahme zu?",
            title: "Offene Frage zum Grundpreis bei einer Ware mit Mengenangabe",
        },
        en: {
            observation:
                "At `{url}` the title gives the quantity “{quantity}”, but no unit price, such as per kilogram or per litre, stands next to the price.",
            recommendation:
                "Goods sold by weight, volume, length or area need a unit price next to the total price unless an exception applies. Does an exception apply here?",
            title: "Open question about the unit price of goods with a stated quantity",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.prices,
};

export default unitPriceQuestion;
