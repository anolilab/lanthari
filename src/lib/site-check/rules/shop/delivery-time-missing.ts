import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, egbgb, STEP } from "@/lib/site-check/rules/shop/shared";
import { DELIVERY_TIME } from "@/lib/site-check/shop/patterns";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, delivery time. EGBGB Art. 246a § 1 Abs. 1 Satz 1 Nr. 10 (as the research note lists it): payment, delivery
 * and performance terms and the delivery date. Searched: words for a delivery time on any page read, which includes the
 * shipping page when the loader read it. A word list finds wording, not a promise, so the result says "not found".
 */

const deliveryTimeMissing: RuleDefinition<ShopScan> = {
    basis: [egbgb("Abs. 1 Satz 1 Nr. 10")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        return [...site.views, ...site.legalViews].some((view) => DELIVERY_TIME.test(view.folded)) ? [] : absent(site, { count: site.views.length });
    },
    fix: {
        change: {
            de: "Die Lieferzeit oder den Liefertermin im Text bei den Produkten oder auf der Seite zu Versand und Zahlung nennen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "State the delivery time or the delivery date in the text at the products or on the shipping and payment page. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Der sichtbare Text bei den Produkten oder auf der Seite zu Versand und Zahlung nennt eine Lieferzeit oder einen Liefertermin.",
            en: "The visible text at the products or on the shipping and payment page names a delivery time or a delivery date.",
        },
    },
    group: "shop",
    id: "shop-delivery-time-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Auf den {count} gelesenen Seiten wurde keine Angabe zur Lieferzeit gefunden, etwa „Lieferzeit“ oder „Lieferung innerhalb von“.",
            recommendation: "Die Lieferzeit oder den Liefertermin nennen, bei den Produkten oder auf der Seite zu Versand und Zahlung.",
            title: "Keine Angabe zur Lieferzeit gefunden",
        },
        en: {
            observation: "On the {count} pages read, no statement about the delivery time was found, such as “Lieferzeit” or “Lieferung innerhalb von”.",
            recommendation: "State the delivery time or the delivery date, at the products or on the shipping and payment page.",
            title: "No statement about the delivery time found",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.information,
};

export default deliveryTimeMissing;
