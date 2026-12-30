import { hasEmail, hasPostalAddress } from "@/lib/site-check/legal/keywords";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent } from "@/lib/site-check/rules/shop/shared";
import { uwg3s1 } from "@/lib/site-check/rules/legal/sources";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * UWG Art. 3 Abs. 1 Bst. s Z 1: on a site that offers goods or services in electronic commerce, clear and complete details of the provider's
 * identity and contact address, the electronic mail address included. Whether the site offers anything that way is decided by the gate every
 * shop rule uses (its pages look like a shop, or the owner says contracts are made online). The details are looked for the way the imprint rules
 * look for them (a street with a number, a four-digit postcode and a city; an e-mail address) on every page that was read, because the Act names
 * no page. The name is not looked for: a text search cannot tell an identity from a word. The provision is not limited to consumers, so a shop for
 * businesses is read too.
 */
const identityContactCh: RuleDefinition<ShopScan> = {
    basis: [uwg3s1],
    evaluate: (input) => {
        const stopped = gate(input, { consumersOnly: false });

        if (stopped) {
            return stopped;
        }

        const pages = input.http.pages.filter((page) => page.status === 200 && isHtml(page)).map((page) => parsedBody(page));
        const hasAddress = pages.some((parsed) => hasPostalAddress(parsed.text, parsed, "ch"));
        const hasMail = pages.some((parsed) => hasEmail(parsed.text, parsed));

        return hasAddress && hasMail ? [] : absent(shopSiteOf(input.http), { count: pages.length, hasAddress: String(hasAddress), hasEmail: String(hasMail) });
    },
    fix: {
        change: {
            de: "Im Impressum oder auf einer Kontaktseite, die von jeder Seite aus erreichbar ist, den Namen oder die Firma, die Anschrift (Straße mit Hausnummer, Postleitzahl, Ort) und eine E-Mail-Adresse als sichtbaren Text angeben. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint or on a contact page that every page links to, give the name or firm, the address (street with house number, postcode, city) and an e-mail address as visible text. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Eine von jeder Seite verlinkte Seite zeigt Name oder Firma, Straße mit Hausnummer, Postleitzahl, Ort und eine E-Mail-Adresse als Text und nicht als Bild.",
            en: "A page linked from every page shows the name or firm, street with house number, postcode, city and an e-mail address as text and not as an image.",
        },
    },
    group: "shop",
    id: "shop-identity-contact-ch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf den {count} gelesenen Seiten wurde per Textsuche nicht beides gefunden, nämlich eine Folge aus Straße mit Hausnummer, Postleitzahl und Ort (gefunden: {hasAddress}) und eine E-Mail-Adresse (gefunden: {hasEmail}). Art. 3 Abs. 1 Bst. s Z 1 UWG nennt für Waren, Werke oder Leistungen im elektronischen Geschäftsverkehr klare und vollständige Angaben über die Identität und die Kontaktadresse einschließlich derjenigen der elektronischen Post. Dass die Seite so etwas anbietet, ist aus Merkmalen ihrer Seiten oder aus der Angabe des Betreibers gelesen. Der Name wurde nicht gesucht.",
            recommendation: `Prüfen, ob Identität und Kontaktadresse mit E-Mail-Adresse klar und vollständig auf der Seite stehen und nicht nur als Bild oder per Skript erzeugt werden. Das ist eine Schlagwortsuche und keine Rechtsprüfung. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Auf den Seiten des Shops wurden Anschrift oder E-Mail-Adresse per Textsuche nicht gefunden",
        },
        en: {
            observation:
                "On the {count} pages that were read, a text search did not find both a street with a house number followed by a postcode and a city (found: {hasAddress}) and an e-mail address (found: {hasEmail}). Art. 3 para. 1 let. s item 1 UWG names, for goods, works or services offered in electronic commerce, clear and complete details of the identity and the contact address including the electronic mail address. That the site offers something that way is read from features of its pages or from the operator's statement. The name was not searched for.",
            recommendation: `Check that identity and contact address with an e-mail address are stated clearly and completely on the site and not only as an image or built by a script. This is a keyword search, not a legal review. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "No address or e-mail address found on the shop's pages by text search",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "medium",
    stepKey: "shop-identity-ch",
};

export default identityContactCh;
