import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasPostalAddress } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintAddressMissingRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 1")],
    evaluate: (input) => onPage(input, "imprint", (page) => (hasPostalAddress(page.text, page.parsed) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "Im Impressum Name und vollständige Anschrift (Straße mit Hausnummer, Postleitzahl, Ort) als sichtbaren Text angeben. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint, give the name and the full address (street with house number, postcode, city) as visible text. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Impressumsseite zeigt Name, Straße mit Hausnummer, Postleitzahl und Ort als Text und nicht als Bild.",
            en: "The imprint page shows the name, street with house number, postcode and city as text and not as an image.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-address-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde keine Folge aus Straße mit Hausnummer, Postleitzahl und Ort gefunden. DDG § 5 Abs. 1 Nr. 1 nennt Name und Anschrift, unter der der Anbieter niedergelassen ist.",
            recommendation: [
                "Prüfen, ob Name und vollständige Anschrift im Impressum stehen. Der Name lässt sich per Textsuche nicht sicher erkennen und wurde nicht geprüft.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Im Impressum wurde keine Anschrift per Textsuche gefunden",
        },
        en: {
            observation:
                "No street with a house number followed by a postcode and a city was found on `{url}`. DDG § 5(1) no. 1 names the provider's name and the address where it is established.",
            recommendation: [
                "Check that the name and the full address are in the imprint. The name cannot be recognised reliably by text search and was not checked.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No postal address found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "legal-imprint",
};

export default imprintAddressMissingRule;
