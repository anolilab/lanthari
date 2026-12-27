import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasPostalAddress } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { ecg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Austrian counterpart of `legal-imprint-address-missing`: the same search for a street with a number, a postcode and a city, with a four-digit postcode, and ECG § 5 Abs. 1 Z 2 as the basis. */
const imprintAddressMissingAtRule: RuleDefinition<LegalInput> = {
    basis: [ecg5(" Z 2")],
    evaluate: (input) => onPage(input, "imprint", (page) => (hasPostalAddress(page.text, page.parsed, "at") ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "Im Impressum Name oder Firma und die vollständige Anschrift (Straße mit Hausnummer, Postleitzahl, Ort) als sichtbaren Text angeben. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint, give the name or firm and the full address (street with house number, postcode, city) as visible text. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Impressumsseite zeigt Name oder Firma, Straße mit Hausnummer, Postleitzahl und Ort als Text und nicht als Bild.",
            en: "The imprint page shows the name or firm, street with house number, postcode and city as text and not as an image.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-address-missing-at",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde keine Folge aus Straße mit Hausnummer, Postleitzahl und Ort gefunden. ECG § 5 Abs. 1 Z 2 nennt die geografische Anschrift, unter der der Diensteanbieter niedergelassen ist.",
            recommendation: [
                "Prüfen, ob Name oder Firma (Z 1) und die vollständige Anschrift im Impressum stehen. Der Name lässt sich per Textsuche nicht sicher erkennen und wurde nicht geprüft.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Im Impressum wurde keine Anschrift per Textsuche gefunden",
        },
        en: {
            observation:
                "No street with a house number followed by a postcode and a city was found on `{url}`. ECG § 5(1) item 2 names the geographical address at which the service provider is established.",
            recommendation: [
                "Check that the name or firm (item 1) and the full address are in the imprint. The name cannot be recognised reliably by text search and was not checked.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No postal address found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "high",
    stepKey: "legal-imprint-at",
};

export default imprintAddressMissingAtRule;
