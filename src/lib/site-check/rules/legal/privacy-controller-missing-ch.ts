import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasController } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { dsg19 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Swiss counterpart of `legal-privacy-controller-missing`: the same search for an address or an e-mail address after the word controller, with a four-digit postcode, and DSG Art. 19 Abs. 2 Bst. a as the basis. */
const privacyControllerMissingChRule: RuleDefinition<LegalInput> = {
    basis: [dsg19("Abs. 2 Bst. a")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasController(page.text, "ch") ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung den Verantwortlichen mit Namen und Kontaktdaten (Anschrift, E-Mail-Adresse) nennen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the controller with name and contact details (address, e-mail address). A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt den Verantwortlichen mit Anschrift und E-Mail-Adresse.",
            en: "The privacy policy names the controller with an address and an e-mail address.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-controller-missing-ch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht nach dem Wort Verantwortlicher keine Anschrift mit Postleitzahl und Ort und keine E-Mail-Adresse in der Nähe. Art. 19 Abs. 2 Bst. a DSG nennt die Identität und die Kontaktdaten des Verantwortlichen.",
            recommendation: ["Prüfen, ob der Verantwortliche mit Identität und Kontaktdaten genannt ist.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde der Verantwortliche per Textsuche nicht gefunden",
        },
        en: {
            observation:
                "On `{url}` no address with a postcode and a city and no e-mail address follow the word controller closely. Art. 19 para. 2 let. a DSG names the identity and the contact details of the controller.",
            recommendation: ["Check that the controller is named with identity and contact details.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The controller was not found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "medium",
    stepKey: "legal-privacy-ch",
};

export default privacyControllerMissingChRule;
