import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, noPricedPage, pangv, STEP } from "@/lib/site-check/rules/shop/shared";
import { SHIPPING_NOTICE } from "@/lib/site-check/shop/patterns";
import { hasPrice, isProductView, shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH08 (shipping). PAngV § 6 Abs. 1 Nr. 2: for distance sales, state whether freight, delivery or shipping
 * costs are added; Abs. 2: their amount, where it can reasonably be calculated beforehand. Only the notice is searched, on
 * the pages that show prices or offer a product. Whether the amount can be calculated in advance is the owner's to say.
 */

const shippingNoticeMissing: RuleDefinition<ShopScan> = {
    basis: [pangv("6", "§ 6 Abs. 1 Nr. 2 und Abs. 2")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);
        const priced = site.views.filter((view) => hasPrice(view));

        if (priced.length === 0) {
            return noPricedPage();
        }

        return site.views.some((view) => (hasPrice(view) || isProductView(view)) && SHIPPING_NOTICE.test(view.folded))
            ? []
            : absent(site, { count: priced.length });
    },
    fix: {
        change: {
            de: "Auf Seiten mit Preisen im Text angeben, ob Fracht-, Liefer- oder Versandkosten zusätzlich anfallen, und ihre Höhe nennen, soweit sie sich vorher berechnen lässt. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On pages that show prices, state in the text whether freight, delivery or shipping costs are added, and give their amount where it can be calculated beforehand. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Seite mit Preisen steht im sichtbaren Text ein Hinweis auf Versandkosten, etwa „zzgl. Versandkosten“ oder „versandkostenfrei“.",
            en: "On every page with prices, the visible text carries a notice about shipping costs, such as “zzgl. Versandkosten” or “versandkostenfrei”.",
        },
    },
    group: "shop",
    id: "shop-shipping-notice-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf {count} gelesenen Seiten mit Preisen wurde kein Hinweis auf Versandkosten gefunden, etwa „zzgl. Versandkosten“ oder „versandkostenfrei“.",
            recommendation:
                "Angeben, ob zusätzlich Fracht-, Liefer- oder Versandkosten anfallen, und ihre Höhe nennen, soweit sie sich vorher berechnen lässt.",
            title: "Kein Hinweis auf Versandkosten gefunden",
        },
        en: {
            observation:
                "On {count} pages read that show prices, no notice about shipping costs was found, such as “zzgl. Versandkosten” or “versandkostenfrei”.",
            recommendation: "State whether freight, delivery or shipping costs are added, and give their amount where it can be calculated beforehand.",
            title: "No notice about shipping costs found",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.prices,
};

export default shippingNoticeMissing;
