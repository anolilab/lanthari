import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { gpsr19, noPricedPage, question, shipsGoods, STEP } from "@/lib/site-check/rules/shop/shared";
import { isProductView, shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Regulation (EU) 2023/988 Art. 19: whoever offers products online must show, in the offer, the manufacturer's name and postal and e-mail address (the
 * responsible person in the Union for a manufacturer outside it), details that identify the product, and any warnings or safety information that the
 * product or its packaging has to carry. The rule is a question and always asks a shop that ships goods and has product pages that were read. The check
 * reads words, it cannot tell whether the details are complete or right, whether they stand at every product, or whether the Regulation covers a product
 * (specific Union rules go first, Art. 2). It counts the product pages that show a word for the manufacturer or the responsible person and the ones that
 * show a word for a warning or safety information, in German and English, and gives the counts as context only. The words are searched in the whole text
 * of a page, navigation and footer included, because the page view has no main content, so a count says that a word is on the page and not that the
 * details are in the offer. The question is about the shop, not about one page: the example address is the first one in code-point order and stands in plain
 * text, so the finding's anchor is the rule's id whatever page a check read or listed first, and the result's `page` names the example, so a check that did
 * not read it does not take the question for settled.
 */

/** A word for the manufacturer or the responsible person, at a word boundary, so `Herstellergarantie` does not count. */
const MANUFACTURER_WORDS =
    /\bhersteller\b|verantwortliche person|eu-verantwortlich|\bgpsr\b|inverkehrbringer|\bmanufacturer\b|responsible person|eu[- ]responsible/;

const SAFETY_WORDS =
    /sicherheitshinweis|sicherheitsinformation|sicherheitsangabe|warnhinweis|produktsicherheit|safety information|\bwarnings?\b|product safety/;

const productSafetyQuestion: RuleDefinition<ShopScan> = {
    basis: [gpsr19],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        if (!shipsGoods(input, site)) {
            return [];
        }

        // The start page is a listing at best, so it is not a product page even when it has an add-to-cart control. In the order of the addresses, so
        // that the example does not change with the order the pages were read in.
        const products = site.views
            .filter((view) => isProductView(view) && view.page.role !== "start")
            // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target (ES2022) has no toSorted; `filter` made a new array
            .sort((left, right) => (left.page.finalUrl < right.page.finalUrl ? -1 : Number(left.page.finalUrl > right.page.finalUrl)));
        const [firstProduct] = products;

        if (firstProduct === undefined) {
            return noPricedPage();
        }

        const withoutManufacturer = products.filter((view) => !MANUFACTURER_WORDS.test(view.folded));

        const example = (withoutManufacturer[0] ?? firstProduct).page.finalUrl;

        // The result is about the page it names, so a later check that did not read that page does not take the question for settled.
        return [
            {
                ...question({
                    count: products.length,
                    url: truncateQuote(example),
                    withManufacturer: products.length - withoutManufacturer.length,
                    withSafety: products.filter((view) => SAFETY_WORDS.test(view.folded)).length,
                }),
                page: example,
            },
        ];
    },
    fix: {
        change: {
            de: "Bei jedem Produkt im Angebot den Hersteller mit Namen, eingetragenem Handelsnamen oder eingetragener Handelsmarke sowie Postanschrift und E-Mail-Adresse nennen, bei einem Hersteller außerhalb der EU die verantwortliche Person in der EU mit Name, Postanschrift und E-Mail-Adresse, die Angaben zur Identifizierung des Produkts angeben (Abbildung, Art, Produktkennung) und die Warnhinweise und Sicherheitsinformationen zeigen, die auf dem Produkt oder auf der Verpackung anzubringen oder in einer Begleitunterlage beizufügen sind, in einer für Verbraucher leicht verständlichen Sprache, die der Mitgliedstaat festlegt, in dem das Produkt bereitgestellt wird. Die Angaben beim Hersteller oder Lieferanten anfordern, wenn sie fehlen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "For every product on offer, name the manufacturer with name, registered trade name or registered trademark and postal and e-mail address. For a manufacturer outside the EU, name the responsible person in the EU with name, postal address and e-mail address. Give the details that identify the product (image, type, product identifier) and show the warnings and safety information that are to be affixed to the product or its packaging or enclosed in an accompanying document, in a language that consumers easily understand and that the Member State determines in which the product is made available. Ask the manufacturer or supplier for the details if they are missing. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Produktseite stehen der Hersteller mit Name sowie Post- und E-Mail-Adresse, bei einem Hersteller außerhalb der EU die verantwortliche Person in der EU, die Angaben zur Identifizierung des Produkts und die Warn- und Sicherheitshinweise, soweit es welche gibt.",
            en: "Every product page shows the manufacturer with name and postal and e-mail address, for a manufacturer outside the EU the responsible person in the EU, the details that identify the product and the warnings and safety information, where there are any.",
        },
    },
    group: "shop",
    id: "shop-product-safety-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Der Shop scheint Waren zu versenden. Von {count} gelesenen Produktseiten enthalten {withManufacturer} ein Wort für den Hersteller oder eine verantwortliche Person und {withSafety} ein Wort für Warn- oder Sicherheitshinweise, zum Beispiel die Seite {url}. Die Wörter werden im ganzen Text einer Seite gesucht, auch in Navigation und Fußzeile. Ein Wort zeigt nur, dass es auf der Seite steht, und nicht, dass die Angaben im Angebot stehen, vollständig oder richtig sind. Nach Art. 19 der Verordnung (EU) 2023/988 muss das Angebot eines Produkts, das online auf dem Markt bereitgestellt wird, mindestens folgende eindeutige und gut sichtbare Angaben enthalten, nämlich Name, eingetragenen Handelsnamen oder eingetragene Handelsmarke des Herstellers mit Postanschrift und E-Mail-Adresse, bei einem Hersteller außerhalb der Union Name, Postanschrift und E-Mail-Adresse der verantwortlichen Person in der Union, Angaben zur Identifizierung des Produkts einschließlich einer Abbildung, der Art und sonstiger Produktidentifikatoren, und etwaige Warnhinweise oder Sicherheitsinformationen. Die Verordnung gilt seit dem 13. Dezember 2024. Die Prüfung erkennt nicht, ob die Verordnung für ein Produkt gilt. Stehen bei jedem Produkt im Angebot diese Angaben?",
            recommendation:
                "Bei den Produktseiten prüfen, ob Hersteller mit Postanschrift und E-Mail-Adresse, Produktidentifizierung und Sicherheitsangaben im Angebot stehen, und fehlende Angaben beim Hersteller oder Lieferanten anfordern. Die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Frage zu den Angaben zu Hersteller und Produktsicherheit im Angebot",
        },
        en: {
            observation:
                "The shop appears to ship goods. Of {count} product pages that were read, {withManufacturer} contain a word for the manufacturer or a responsible person and {withSafety} contain a word for warnings or safety information, for example the page {url}. The words are searched in the whole text of a page, navigation and footer included. A word only shows that it is on the page, not that the details are in the offer, complete or right. Under Art. 19 of Regulation (EU) 2023/988, the offer of a product made available on the market online must contain at least the following clear and prominent details, namely the name, registered trade name or registered trademark of the manufacturer with postal address and e-mail address, for a manufacturer outside the Union the name, postal address and e-mail address of the responsible person in the Union, details that identify the product, including an image, its type and other product identifiers, and any warnings or safety information. The Regulation has applied since 13 December 2024. The check cannot tell whether the Regulation covers a product. Does every product on offer show these details?",
            recommendation:
                "Check on the product pages whether the manufacturer with postal and e-mail address, the product identification and the safety details are in the offer, and ask the manufacturer or supplier for missing details. The legal question is for a qualified review.",
            title: "Question about the manufacturer and product safety details in the offer",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.productSafety,
};

export default productSafetyQuestion;
