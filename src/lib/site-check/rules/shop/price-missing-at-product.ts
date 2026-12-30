import { gate } from "@/lib/site-check/rules/shop/gate";
import { missing, noPricedPage, pangv, STEP, withGaps } from "@/lib/site-check/rules/shop/shared";
import { hasPrice, isProductView, shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH09. PAngV § 10 Abs. 4: goods offered in catalogues or on screens are marked by stating the price directly
 * at the picture or description. A page that offers a product (an add-to-cart control, or product data with an offer)
 * and shows no price text is reported. A price that a script draws after load is not in the markup the scan reads.
 */

const priceMissingAtProduct: RuleDefinition<ShopScan> = {
    basis: [pangv("10", "§ 10 Abs. 4")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);
        const products = site.views.filter((view) => isProductView(view));

        if (products.length === 0) {
            return noPricedPage();
        }

        return withGaps(
            site,
            products.filter((view) => !hasPrice(view)).map((view) => missing({ url: view.page.finalUrl })),
        );
    },
    fix: {
        change: {
            de: "Den Preis direkt bei der Abbildung oder Beschreibung der Ware im HTML der Produktseite ausgeben, nicht erst per Skript nachladen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Output the price directly at the picture or description of the goods in the HTML of the product page, not loaded afterwards by a script. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Der Quelltext der Produktseite enthält den Preis im Text bei der Ware.",
            en: "The source of the product page contains the price in the text at the goods.",
        },
    },
    group: "shop",
    id: "shop-price-missing-at-product",
    kind: "measured",
    messages: {
        de: {
            observation: "Auf `{url}` wird ein Produkt angeboten, aber im Text der Seite steht kein Preis.",
            recommendation:
                "Den Preis direkt bei der Abbildung oder Beschreibung der Ware angeben. Wird er erst per Skript nachgeladen, lässt sich das mit dieser Prüfung nicht erkennen.",
            title: "Auf einer Produktseite wurde kein Preis im Text gefunden",
        },
        en: {
            observation: "A product is offered at `{url}`, but the text of the page has no price.",
            recommendation: "State the price directly at the picture or description of the goods. If a script loads it afterwards, this check cannot see it.",
            title: "No price found in the text of a product page",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.prices,
};

export default priceMissingAtProduct;
