import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { battdg24, battery74, noPricedPage, question, shipsGoods, STEP } from "@/lib/site-check/rules/shop/shared";
import { BATTERY_INFO, batteryProducts, hasLeftOutOffer, productViews } from "@/lib/site-check/shop/labelling";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * BattDG § 24 Abs. 3 with Regulation (EU) 2023/1542 Art. 74: a dealer that sells batteries to end users by distance contract gives the information on waste
 * prevention and the collection of waste batteries (Art. 74 Abs. 1 and 2) and the notices of § 24 Abs. 1 and 2 clearly visible in the media it uses and easy to
 * find on its website, or encloses them in the parcel in writing. Chapter VIII of the Regulation has applied since 18 August 2025, the BattDG is in force since
 * 7 October 2025. The enclosure alternative means a site can meet the duty without a word on its pages, so the rule is a question, never a finding. It asks
 * only a shop that ships goods and has a product page whose heading, structured data name or address names a battery. A title that names a device, such as a
 * cordless drill or a vacuum cleaner, is left out: Art. 1 Abs. 3 of the Regulation covers batteries built into products, but § 14 Abs. 1 Satz 3 BattDG leaves
 * products with built-in waste batteries out of the take-back, and the question is about batteries by their own name. The information is a duty of the site, not of a product page, so the words are searched on every page that was read, the footer and the legal pages
 * included. The marking duties of Art. 13 are on the battery, and several of their dates depend on an implementing act, so the rule leaves them out. Germany
 * only: the Austrian implementing law was not read.
 */

const batteryInformationQuestion: RuleDefinition<ShopScan> = {
    basis: [battery74, battdg24],
    elsewhereNote: "battery-information",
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

        const batteries = batteryProducts(products);
        const [first] = batteries;

        if (first === undefined) {
            return [];
        }

        // The result is about the page it names, so a later check that did not read that page does not take the question for settled.
        return [
            {
                ...question({
                    count: batteries.length,
                    product: first.shown,
                    url: truncateQuote(first.view.page.finalUrl),
                    withInformation: site.views.filter((view) => BATTERY_INFO.test(view.folded)).length,
                }),
                page: first.view.page.finalUrl,
            },
        ];
    },
    fix: {
        change: {
            de: "Klären, ob der Shop Batterien oder Akkus als eigene Produkte an Endnutzer abgibt und nicht nur Geräte mit eingebauter Batterie. Wenn ja, auf der Internetseite leicht auffindbar und gut sichtbar den Hinweis geben, dass Altbatterien im Handelsgeschäft oder bei den eingerichteten Rückgabemöglichkeiten unentgeltlich zurückgegeben werden können und dass Endnutzer zur Rückgabe gesetzlich verpflichtet sind, sowie die Informationen zur Abfallvermeidung und zur getrennten Sammlung nach Art. 74 Abs. 1 und 2 der Verordnung (EU) 2023/1542. Alternativ die Informationen der Warensendung schriftlich beifügen. Bei der Bestellung die Rückgabemöglichkeiten für Altbatterien nennen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the shop supplies batteries or rechargeable batteries as products of their own to end users, and not only devices with a built-in battery. If it does, give the notice on the website, easy to find and clearly visible, that waste batteries can be returned free of charge at the shop or at the return options set up and that end users are obliged by law to return them, together with the information on waste prevention and separate collection under Art. 74(1) and (2) of Regulation (EU) 2023/1542. Alternatively, enclose the information in writing with the parcel. Name the return options for waste batteries when the battery is ordered. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf der Internetseite steht leicht auffindbar der Hinweis zur Rückgabe von Altbatterien mit den Informationen nach der Batterieverordnung, oder die Informationen liegen der Warensendung schriftlich bei, und bei der Bestellung sind die Rückgabemöglichkeiten genannt.",
            en: "The website shows, easy to find, the notice on returning waste batteries with the information under the Batteries Regulation, or the information is enclosed in writing with the parcel, and the return options are named when the battery is ordered.",
        },
    },
    group: "shop",
    id: "shop-battery-information-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Der Shop scheint Waren zu versenden. Von den gelesenen Produktseiten nennen {count} nach Überschrift, Name in den strukturierten Daten oder Adresse eine Batterie oder einen Akku, zum Beispiel die Seite {url} mit dem Namen „{product}“. Auf {withInformation} der gelesenen Seiten, Fußzeile und Rechtstexte eingeschlossen, steht ein Wort für Altbatterien, ihre Rückgabe oder die Batterieverordnung. Die Informationen dürfen der Warensendung auch beiliegen, deshalb zeigt ein fehlendes Wort keinen Mangel, und ein Wort zeigt nur, dass es auf der Seite steht, und nicht, dass die Informationen vollständig sind. Die Prüfung kann auch eine Seite erfassen, die kein einzelnes Produkt zeigt, etwa eine Zubehör- oder Kategorieseite. Nach § 24 Abs. 3 BattDG müssen Händler, die Batterien im Wege von Fernabsatzverträgen an Endnutzer abgeben, die Informationen nach Art. 74 Abs. 4 und 5 in Verbindung mit Art. 74 Abs. 1 und 2 der Verordnung (EU) 2023/1542 und die Hinweise nach § 24 Abs. 1 und 2 BattDG gut sichtbar in den verwendeten Darstellungsmedien und leicht auffindbar auf der Internetseite geben oder der Warensendung schriftlich beifügen. Die Verordnung gilt in diesem Teil seit dem 18. August 2025, das Gesetz seit dem 7. Oktober 2025. Nach Art. 62 Abs. 1, 2 und 4 der Verordnung nimmt ein Händler, der Batterien im Fernabsatz abgibt, Altbatterien der Kategorien unentgeltlich zurück, die er anbietet. Bei Geräte- und LV-Batterien verlangt § 14 Abs. 2 BattDG dafür geeignete Rückgabemöglichkeiten in zumutbarer Entfernung zum Endnutzer. Nach Art. 62 Abs. 5 der Verordnung wird der Endnutzer bei der Bestellung der Batterie über die Rücknahme informiert, und das liest die Prüfung nicht. Die Prüfung erkennt nicht, ob der Shop Batterien als eigene Produkte an Endnutzer abgibt und nicht nur Geräte mit eingebauter Batterie. Gibt er Batterien ab, stehen dann diese Informationen auf der Internetseite, oder liegen sie der Sendung bei?",
            recommendation:
                "Klären, ob der Shop Batterien oder Akkus als eigene Produkte an Endnutzer abgibt. Wenn ja, die Informationen und Hinweise leicht auffindbar auf der Internetseite geben oder der Sendung beilegen und bei der Bestellung die Rückgabemöglichkeiten nennen. Die Rechtsfrage bleibt einer fachkundigen Prüfung vorbehalten.",
            title: "Frage zu den Informationen über Altbatterien beim Verkauf von Batterien",
        },
        en: {
            observation:
                "The shop appears to ship goods. Of the product pages that were read, {count} name a battery or rechargeable battery by heading, name in the structured data or address, for example the page {url} named “{product}”. On {withInformation} of the pages that were read, footer and legal texts included, there is a word for waste batteries, returning them or the Batteries Regulation. The information may also be enclosed with the parcel, so a missing word shows no defect, and a word only shows that it is on the page, not that the information is complete. The check can also take a page that shows no single product, such as an accessory page or a category page. Under § 24(3) BattDG, dealers that supply batteries to end users by distance contract must give the information under Art. 74(4) and (5) in conjunction with Art. 74(1) and (2) of Regulation (EU) 2023/1542 and the notices under § 24(1) and (2) BattDG clearly visible in the media used and easy to find on the website, or enclose it in writing with the parcel. The Regulation has applied to this part since 18 August 2025, the Act since 7 October 2025. Under Art. 62(1), (2) and (4) of the Regulation, a dealer that supplies batteries by distance contract takes back waste batteries of the categories it offers free of charge. For portable and LMT batteries, § 14(2) BattDG requires suitable return options within a reasonable distance of the end user. Under Art. 62(5) of the Regulation the end user is told about the take-back arrangements when ordering the battery, and the check does not read that. The check cannot tell whether the shop supplies batteries as products of their own to end users and not only devices with a built-in battery. If it does supply batteries, is this information on the website, or enclosed with the parcel?",
            recommendation:
                "Find out whether the shop supplies batteries or rechargeable batteries as products of their own to end users. If it does, give the information and notices easy to find on the website or enclose them with the parcel, and name the return options when the battery is ordered. The legal question is for a qualified review.",
            title: "Question about the information on waste batteries when selling batteries",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.batteryInformation,
};

export default batteryInformationQuestion;
