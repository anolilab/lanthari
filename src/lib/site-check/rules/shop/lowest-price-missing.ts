import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { missing, pangv, STEP, withGaps } from "@/lib/site-check/rules/shop/shared";
import { LOWEST_PRICE, REDUCTION_TEXT, STRUCK_PRICE } from "@/lib/site-check/shop/patterns";
import { hasPrice, shopSiteOf } from "@/lib/site-check/shop/site";
import { around } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH12. PAngV § 11 Abs. 1: with every announced reduction of the price of goods, state the lowest total price of
 * the last 30 days. Found here: a reduction signal (a struck-through price, "statt", "UVP", "-20 %") and no statement of
 * the lowest price on the same page. The amount cannot be checked from one scan. Individual reductions and goods that
 * spoil quickly are outside § 11 (Abs. 4), which the page cannot show.
 */

const lowestPriceMissing: RuleDefinition<ShopScan> = {
    basis: [pangv("11", "§ 11 Abs. 1 und 4")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["reductions", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        return withGaps(
            site,
            site.views.flatMap((view) => {
                if (!hasPrice(view) || LOWEST_PRICE.test(view.folded)) {
                    return [];
                }

                const text = REDUCTION_TEXT.exec(view.folded);
                const signal = text
                    ? around(view.parsed.text, text.index, text[0].length, 40)
                    : STRUCK_PRICE.exec(view.page.body)?.[0].replaceAll(/<[^<>]{0,200}>/g, " ");

                return signal === undefined ? [] : [missing({ quote: truncateQuote(signal), url: view.page.finalUrl })];
            }),
        );
    },
    fix: {
        change: {
            de: "Bei jeder beworbenen Preissenkung für Waren im Seitentext den niedrigsten Gesamtpreis der letzten 30 Tage vor der Senkung angeben. Der Betrag stammt aus der Preishistorie des Shops. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "With every advertised price reduction for goods, state in the page text the lowest total price of the 30 days before the reduction. The amount comes from the shop's price history. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Neben jeder angezeigten Preissenkung steht im sichtbaren Text der niedrigste Gesamtpreis der letzten 30 Tage, und er stimmt mit der Preishistorie des Shops überein.",
            en: "Next to every displayed price reduction, the visible text gives the lowest total price of the last 30 days, and it matches the shop's price history.",
        },
    },
    group: "shop",
    id: "shop-lowest-price-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Auf `{url}` gibt es ein Zeichen für eine Preissenkung („{quote}“), aber keine Angabe des niedrigsten Preises der letzten 30 Tage.",
            recommendation:
                "Bei jeder beworbenen Preissenkung für Waren den niedrigsten Gesamtpreis der letzten 30 Tage vor der Senkung angeben. Ob der Betrag stimmt, zeigt nur die Preishistorie des Shops.",
            title: "Preissenkung ohne Angabe des niedrigsten Preises der letzten 30 Tage gefunden",
        },
        en: {
            observation: "At `{url}` there is a sign of a price reduction (“{quote}”), but no statement of the lowest price of the last 30 days.",
            recommendation:
                "With every advertised price reduction for goods, state the lowest total price of the 30 days before the reduction. Whether the amount is right shows only in the shop's price history.",
            title: "Price reduction found without the lowest price of the last 30 days",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.prices,
};

export default lowestPriceMissing;
