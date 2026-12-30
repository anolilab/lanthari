import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { pangv, seen, STEP, withGaps } from "@/lib/site-check/rules/shop/shared";
import { NET_PRICE } from "@/lib/site-check/shop/patterns";
import { hasPrice, shopSiteOf } from "@/lib/site-check/shop/site";
import { around } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH10. PAngV § 3 Abs. 1 and § 2 Nr. 3: towards consumers the total price including VAT is stated. A price
 * marked "zzgl. MwSt." is normal in a shop for businesses, so the rule does not run when the owner says businesses only,
 * and it is a hint, not a conclusion, when the shop also sells to consumers.
 */

const netPriceShown: RuleDefinition<ShopScan> = {
    basis: [pangv("3", "§ 3 Abs. 1 und § 2 Nr. 3")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        return withGaps(
            site,
            site.views.flatMap((view) => {
                const match = hasPrice(view) && NET_PRICE.exec(view.folded);

                return match ? [seen({ quote: truncateQuote(around(view.parsed.text, match.index, match[0].length)), url: view.page.finalUrl })] : [];
            }),
        );
    },
    fix: {
        change: {
            de: "Verbrauchern gegenüber im Seitentext den Gesamtpreis einschließlich Umsatzsteuer angeben. Verkauft der Shop nur an Unternehmen, kann der Hinweis auf Nettopreise bleiben. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Towards consumers, state the total price including VAT in the page text. If the shop sells to businesses only, the notice about net prices can stay. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Die für Verbraucher sichtbaren Preise sind Gesamtpreise einschließlich Umsatzsteuer und tragen keinen Zusatz wie „zzgl. MwSt.“.",
            en: "The prices visible to consumers are total prices including VAT and carry no addition such as “zzgl. MwSt.”.",
        },
    },
    group: "shop",
    id: "shop-net-price-shown",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Auf `{url}` steht neben Preisen ein Hinweis auf Nettopreise, nämlich „{quote}“.",
            recommendation:
                "Verbrauchern gegenüber den Gesamtpreis einschließlich Umsatzsteuer angeben. Verkauft der Shop auch an Verbraucher, ist der Hinweis daraufhin zu prüfen.",
            title: "Preise werden mit dem Zusatz „zzgl. MwSt.“ oder als Nettopreis angezeigt",
        },
        en: {
            observation: "At `{url}` a notice about net prices stands next to prices: “{quote}”.",
            recommendation:
                "Towards consumers, state the total price including VAT. If the shop also sells to consumers, the notice needs to be checked for that.",
            title: "Prices are shown with “zzgl. MwSt.” or as net prices",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.prices,
};

export default netPriceShown;
