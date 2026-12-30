import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, noPricedPage, pangv, STEP } from "@/lib/site-check/rules/shop/shared";
import { VAT_NOTICE } from "@/lib/site-check/shop/patterns";
import { hasPrice, isProductView, shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH08 (VAT). PAngV § 6 Abs. 1 Nr. 1: for distance sales, state that the prices contain VAT and other price
 * components. Searched: the pages that show prices or offer a product. A statement that no VAT is charged (a small-business notice) counts as a
 * notice here; a bare mention of the UStG, as in the imprint, does not.
 */

const SMALL_BUSINESS = /kleinunternehmer|19 (?:abs\. ?1 )?ustg/;

const vatNoticeMissing: RuleDefinition<ShopScan> = {
    basis: [pangv("6", "§ 6 Abs. 1 Nr. 1")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);
        const priced = site.views.filter((view) => hasPrice(view));

        if (priced.length === 0) {
            return noPricedPage();
        }

        // A small business states no VAT, and says so in its terms or its imprint.
        if (site.legalViews.some((view) => SMALL_BUSINESS.test(view.folded))) {
            return [];
        }

        return site.views.some((view) => (hasPrice(view) || isProductView(view)) && VAT_NOTICE.test(view.folded)) ? [] : absent(site, { count: priced.length });
    },
    fix: {
        change: {
            de: "Bei den Preisen oder an einer Stelle, die klar zu ihnen gehört, im Seitentext angeben, dass sie die Umsatzsteuer und sonstige Preisbestandteile enthalten. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Next to the prices, or in a place that clearly belongs to them, state in the page text that they include VAT and other price components. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: "<p>Alle Preise inkl. MwSt.</p>", language: "html" }],
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Seite mit Preisen steht im sichtbaren Text ein Hinweis, dass die Preise die Umsatzsteuer enthalten, etwa „inkl. MwSt.“.",
            en: "On every page with prices, the visible text carries a notice that the prices include VAT, such as “inkl. MwSt.”.",
        },
    },
    group: "shop",
    id: "shop-vat-notice-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf {count} gelesenen Seiten mit Preisen wurde kein Hinweis gefunden, dass die Preise die Umsatzsteuer enthalten, etwa „inkl. MwSt.“.",
            recommendation:
                "Bei den Preisen oder an einer Stelle, die klar zu ihnen gehört, angeben, dass sie die Umsatzsteuer und sonstige Preisbestandteile enthalten.",
            title: "Kein Hinweis auf die enthaltene Umsatzsteuer gefunden",
        },
        en: {
            observation: "On {count} pages read that show prices, no notice was found that the prices include VAT, such as “inkl. MwSt.”.",
            recommendation: "State next to the prices, or in a place that clearly belongs to them, that they include VAT and other price components.",
            title: "No notice about VAT included in prices found",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.prices,
};

export default vatNoticeMissing;
