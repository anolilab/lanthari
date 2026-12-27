import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { energyLabel5, noPricedPage, question, shipsGoods, STEP, tyreLabel6 } from "@/lib/site-check/rules/shop/shared";
import { ENERGY_WORDS, energyProducts, hasLeftOutOffer, productViews } from "@/lib/site-check/shop/labelling";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Regulation (EU) 2017/1369 Art. 5 Abs. 1: a dealer shows the energy label of a product that a delegated act covers, in an online offer too, and makes the
 * product information sheet available. The delegated acts name the groups, among them televisions and displays, washing machines, light sources, refrigerating
 * appliances, dishwashers, tumble dryers, smartphones and tablets, ovens and cooker hoods, and Regulation (EU) 2020/740 Art. 6 Abs. 7 does so for car tyres.
 * The rule is a question and asks only a shop that ships goods and has a product page whose heading, structured data name or address names a product of one
 * of these groups (`shop/labelling.ts`). It counts those pages and the ones that show a word for the energy label, the energy class, the product information
 * sheet or the tyre label in the text of the page without its `nav` and `footer` elements. A label that is an image without text is not read, so a count of zero is no finding.
 */

const energyLabelQuestion: RuleDefinition<ShopScan> = {
    basis: [energyLabel5, tyreLabel6],
    evaluate: (input) => {
        const stopped = gate(input, { consumersOnly: false, skipWhen: [["physicalGoods", "no"]] });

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

        const labelled = energyProducts(products);
        const [first] = labelled;

        if (first === undefined) {
            return [];
        }

        const withoutWords = labelled.filter(({ view }) => !ENERGY_WORDS.test(view.main));
        const { shown, view } = withoutWords[0] ?? first;

        // The result is about the page it names, so a later check that did not read that page does not take the question for settled.
        return [
            {
                ...question({
                    count: labelled.length,
                    pages: products.length,
                    product: shown,
                    url: truncateQuote(view.page.finalUrl),
                    withEnergy: labelled.length - withoutWords.length,
                }),
                page: view.page.finalUrl,
            },
        ];
    },
    fix: {
        change: {
            de: "Bei jedem Produkt einer Gruppe, für die ein Energielabel vorgeschrieben ist, das Label des Lieferanten in der Nähe des Preises zeigen, nötigenfalls als Bild mit Link zum Label, und das Produktdatenblatt abrufbar machen, in der Regel über einen Link mit der Angabe „Produktdatenblatt“. Label und Datenblatt beim Lieferanten oder in der Produktdatenbank EPREL abrufen, wenn sie fehlen. Bei Reifen die Reifenkennzeichnung in der Nähe des Preises zeigen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "For every product of a group that needs an energy label, show the supplier's label near the price, if need be as an image that links to the label, and make the product information sheet retrievable, as a rule through a link that says “Produktdatenblatt”. Get the label and the sheet from the supplier or from the EPREL product database if they are missing. For tyres, show the tyre label near the price. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Produktseite eines Produkts mit Energielabel steht das Label in der Nähe des Preises, und das Produktdatenblatt lässt sich abrufen.",
            en: "Every product page of a product with an energy label shows the label near the price, and the product information sheet can be retrieved.",
        },
    },
    group: "shop",
    id: "shop-energy-label-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Der Shop scheint Waren zu versenden. Von {pages} gelesenen Produktseiten nennen {count} nach Überschrift, Name in den strukturierten Daten oder Adresse ein Produkt aus einer Gruppe mit Energielabel, etwa einen Fernseher, eine Waschmaschine, ein Leuchtmittel, ein Kühlgerät, einen Geschirrspüler, einen Wäschetrockner, ein Smartphone, einen Backofen oder einen Autoreifen. Ein Beispiel ist die Seite {url} mit dem Namen „{product}“. Auf {withEnergy} dieser Seiten steht im Text der Seite ohne die Elemente für Navigation und Fußzeile ein Wort für das Energielabel, die Energieeffizienzklasse, das Produktdatenblatt oder die Reifenkennzeichnung. Ein Label, das nur als Bild ohne Text eingebunden ist, wird nicht gelesen, und ein Wort zeigt nur, dass es auf der Seite steht, und nicht, dass das Label zum Produkt gehört oder richtig dargestellt ist. Die Prüfung kann auch eine Seite erfassen, die kein einzelnes Produkt zeigt, etwa eine Zubehör- oder Kategorieseite. Nach Art. 5 Abs. 1 der Verordnung (EU) 2017/1369 stellen Händler das Etikett eines Produkts, das ein delegierter Rechtsakt erfasst, einschließlich im Online-Fernabsatz sichtbar aus und stellen den Kunden das Produktdatenblatt zur Verfügung. Bei Reifen verlangt Art. 6 Abs. 7 der Verordnung (EU) 2020/740, dass die Reifenkennzeichnung beim Verkauf im Internet in der Nähe der Preisangabe angezeigt wird und das Produktdatenblatt abgerufen werden kann. Die Prüfung erkennt nicht, ob ein Produkt unter einen der Rechtsakte fällt. Stehen bei jedem solchen Produkt im Angebot das Label und das Datenblatt?",
            recommendation:
                "Bei den Produktseiten solcher Produkte prüfen, ob das Label in der Nähe des Preises steht und das Produktdatenblatt abrufbar ist, und fehlende Unterlagen beim Lieferanten oder in der Produktdatenbank anfordern. Die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Frage zum Energielabel und zum Produktdatenblatt im Angebot",
        },
        en: {
            observation:
                "The shop appears to ship goods. Of {pages} product pages that were read, {count} name a product of a group with an energy label by heading, name in the structured data or address, such as a television, a washing machine, a light source, a refrigerating appliance, a dishwasher, a tumble dryer, a smartphone, an oven or a car tyre. An example is the page {url} named “{product}”. On {withEnergy} of these pages the text of the page without the navigation and footer elements contains a word for the energy label, the energy class, the product information sheet or the tyre label. A label that is only an image without text is not read, and a word only shows that it is on the page, not that the label belongs to the product or is shown correctly. The check can also take a page that shows no single product, such as an accessory page or a category page. Under Art. 5(1) of Regulation (EU) 2017/1369, dealers display the label of a product that a delegated act covers, in online distance selling too, and make the product information sheet available to customers. For tyres, Art. 6(7) of Regulation (EU) 2020/740 requires that the tyre label is shown near the price when tyres are offered online and that the product information sheet can be retrieved. The check cannot tell whether a product falls under one of the acts. Does every such product on offer show the label and the sheet?",
            recommendation:
                "Check on the product pages of such products whether the label is near the price and the product information sheet can be retrieved, and ask the supplier or the product database for missing documents. The legal question is for a qualified review.",
            title: "Question about the energy label and the product information sheet in the offer",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.energyLabel,
};

export default energyLabelQuestion;
