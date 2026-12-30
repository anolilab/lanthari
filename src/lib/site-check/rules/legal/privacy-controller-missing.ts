import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasController } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyControllerMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe a")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasController(page.text, input.area) ? undefined : notFound({ url: page.url }))),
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
    id: "legal-privacy-controller-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht nach dem Wort Verantwortlicher keine Anschrift und keine E-Mail-Adresse in der Nähe. Art. 13 Abs. 1 Buchstabe a DSGVO nennt Name und Kontaktdaten des Verantwortlichen.",
            recommendation: ["Prüfen, ob der Verantwortliche mit Name und Kontaktdaten genannt ist.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde der Verantwortliche per Textsuche nicht gefunden",
        },
        en: {
            observation:
                "On `{url}` no address and no e-mail address follow the word controller closely. Art. 13(1)(a) GDPR names the controller's name and contact details.",
            recommendation: ["Check that the controller is named with name and contact details.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The controller was not found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyControllerMissingRule;
