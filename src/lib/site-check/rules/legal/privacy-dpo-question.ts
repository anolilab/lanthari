import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasDataProtectionOfficer } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyDpoQuestionRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe b")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasDataProtectionOfficer(page.text) ? undefined : ask({ url: page.url }))),
    fix: {
        change: {
            de: "Klären, ob eine Datenschutzbeauftragte oder ein Datenschutzbeauftragter benannt ist, und die Kontaktdaten gegebenenfalls in der Datenschutzerklärung angeben. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether a data protection officer is appointed and, if so, state the contact details in the privacy policy. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt die Kontaktdaten, oder es ist dokumentiert, dass keine benannt ist.",
            en: "The privacy policy states the contact details, or it is documented that none is appointed.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-dpo-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt das Wort Datenschutzbeauftragter nicht vor. Art. 13 Abs. 1 Buchstabe b DSGVO verlangt die Kontaktdaten gegebenenfalls, also wenn es einen gibt.",
            recommendation: ["Klären, ob ein Datenschutzbeauftragter benannt ist, und seine Kontaktdaten dann angeben.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Frage zum Datenschutzbeauftragten in der Datenschutzerklärung",
        },
        en: {
            observation:
                "The word data protection officer does not appear on `{url}`. Art. 13(1)(b) GDPR asks for the contact details where applicable, that is if there is one.",
            recommendation: ["Find out whether a data protection officer is appointed and state the contact details if so.", KEYWORD_CHECK_SENTENCE.en].join(
                " ",
            ),
            title: "Question about the data protection officer in the privacy policy",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyDpoQuestionRule;
