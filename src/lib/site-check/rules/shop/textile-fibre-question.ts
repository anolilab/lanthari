import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { noPricedPage, question, shipsGoods, STEP, textile16 } from "@/lib/site-check/rules/shop/shared";
import { COMPOSITION_WORDS, FIBRE_SHARE, hasLeftOutOffer, productViews, textileProducts } from "@/lib/site-check/shop/labelling";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Regulation (EU) 1007/2011 Art. 16 Abs. 1: when a textile product is made available on the market, the description of its fibre composition must be clearly
 * visible to consumers before the purchase, also when the purchase is made online. The rule is a question and asks only a shop that ships goods and has a
 * product page whose heading, structured data name or address names clothing or a household textile (`shop/labelling.ts`). It counts those pages and the ones
 * that show a number with a fibre name (`95 % Baumwolle`) or a word for the composition in the text of the page without its `nav` and `footer` elements. Annex V of the Regulation
 * lists products without a duty and the check cannot tell them, so it gives counts and no verdict.
 */

const textileFibreQuestion: RuleDefinition<ShopScan> = {
    basis: [textile16],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        if (!shipsGoods(input, site)) {
            return [];
        }

        const products = productViews(site);

        if (products.length === 0) {
            return hasLeftOutOffer(site) ? [] : noPricedPage();
        }

        const textiles = textileProducts(products);
        const [first] = textiles;

        if (first === undefined) {
            return [];
        }

        const withoutShare = textiles.filter(({ view }) => !FIBRE_SHARE.test(view.main));
        const { shown, view } = withoutShare[0] ?? first;

        // The result is about the page it names, so a later check that did not read that page does not take the question for settled.
        return [
            {
                ...question({
                    count: textiles.length,
                    pages: products.length,
                    product: shown,
                    url: truncateQuote(view.page.finalUrl),
                    withComposition: textiles.filter((entry) => COMPOSITION_WORDS.test(entry.view.main)).length,
                    withShare: textiles.length - withoutShare.length,
                }),
                page: view.page.finalUrl,
            },
        ];
    },
    fix: {
        change: {
            de: "Bei jedem Textilerzeugnis im Angebot die Faserzusammensetzung vor dem Kauf deutlich sichtbar angeben, mit den Namen der Fasern nach Anhang I der Verordnung und ihren Anteilen in Prozent, etwa „95 % Baumwolle, 5 % Elasthan“. Die Angaben beim Hersteller oder Lieferanten anfordern, wenn sie fehlen, und mit dem Etikett am Produkt abgleichen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "For every textile product on offer, state the fibre composition clearly visible before the purchase, with the fibre names from Annex I of the Regulation and their shares in percent, for example “95 % Baumwolle, 5 % Elasthan”. Ask the manufacturer or supplier for the details if they are missing and compare them with the label on the product. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Produktseite eines Textilerzeugnisses steht die Faserzusammensetzung mit Fasernamen und Prozentanteilen, deutlich sichtbar vor dem Kauf.",
            en: "Every product page of a textile product shows the fibre composition with fibre names and percentage shares, clearly visible before the purchase.",
        },
    },
    group: "shop",
    id: "shop-textile-fibre-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Der Shop scheint Waren zu versenden. Von {pages} gelesenen Produktseiten nennen {count} nach Überschrift, Name in den strukturierten Daten oder Adresse ein Textilerzeugnis, etwa Kleidung, Stoff oder Heimtextilien. Ein Beispiel ist die Seite {url} mit dem Namen „{product}“. Auf {withShare} dieser Seiten steht im Text der Seite ohne die Elemente für Navigation und Fußzeile eine Zahl mit einem Fasernamen, etwa „95 % Baumwolle“, und auf {withComposition} ein Wort für die Zusammensetzung. Ein Wort zeigt nur, dass es auf der Seite steht, und nicht, dass die Angabe vollständig, richtig oder vor dem Kauf deutlich sichtbar ist. Die Prüfung kann auch eine Seite erfassen, die kein einzelnes Produkt zeigt, etwa eine Zubehör- oder Kategorieseite. Nach Art. 16 Abs. 1 der Verordnung (EU) 1007/2011 muss die Beschreibung der Faserzusammensetzung eines Textilerzeugnisses, das auf dem Markt bereitgestellt wird, für Verbraucher vor dem Kauf deutlich sichtbar sein, auch wenn der Kauf auf elektronischem Wege erfolgt. Anhang V der Verordnung nennt Erzeugnisse, für die keine Angabe vorgeschrieben ist, und die Prüfung erkennt nicht, ob ein Produkt dazu gehört. Steht bei jedem Textilerzeugnis im Angebot die Faserzusammensetzung?",
            recommendation:
                "Bei den Produktseiten von Textilerzeugnissen prüfen, ob die Faserzusammensetzung mit Fasernamen und Prozentanteilen vor dem Kauf deutlich zu sehen ist, und fehlende Angaben beim Hersteller oder Lieferanten anfordern. Die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Frage zur Angabe der Faserzusammensetzung bei Textilerzeugnissen im Angebot",
        },
        en: {
            observation:
                "The shop appears to ship goods. Of {pages} product pages that were read, {count} name a textile product by heading, name in the structured data or address, such as clothing, fabric or home textiles. An example is the page {url} named “{product}”. On {withShare} of these pages the text of the page without the navigation and footer elements contains a number with a fibre name, such as “95 % Baumwolle”, and on {withComposition} a word for the composition. A word only shows that it is on the page, not that the information is complete, right or clearly visible before the purchase. The check can also take a page that shows no single product, such as an accessory page or a category page. Under Art. 16(1) of Regulation (EU) 1007/2011, the description of the fibre composition of a textile product made available on the market must be clearly visible to consumers before the purchase, also when the purchase is made online. Annex V of the Regulation lists products for which no information is required, and the check cannot tell whether a product is one of them. Does every textile product on offer show the fibre composition?",
            recommendation:
                "Check on the product pages of textile products whether the fibre composition with fibre names and percentage shares is clearly visible before the purchase, and ask the manufacturer or supplier for missing details. The legal question is for a qualified review.",
            title: "Question about the fibre composition of textile products in the offer",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.textileLabelling,
};

export default textileFibreQuestion;
