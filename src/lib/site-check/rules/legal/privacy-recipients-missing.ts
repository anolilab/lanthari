import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasRecipients } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyRecipientsMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe e")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasRecipients(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung die Empfänger oder Kategorien von Empfängern nennen, etwa Hosting-Anbieter und Auftragsverarbeiter. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the recipients or categories of recipients, for example hosting providers and processors. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt Empfänger oder Empfängerkategorien.",
            en: "The privacy policy names recipients or categories of recipients.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-recipients-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt keines der Wörter Empfänger, Auftragsverarbeiter, Dienstleister, Hosting oder Weitergabe vor. Art. 13 Abs. 1 Buchstabe e DSGVO nennt die Empfänger oder Kategorien von Empfängern.",
            recommendation: ["Prüfen, ob Empfänger oder Kategorien von Empfängern genannt sind.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurden keine Empfänger per Textsuche gefunden",
        },
        en: {
            observation:
                "None of the words recipient, processor, service provider, hosting or disclosure appears on `{url}`. Art. 13(1)(e) GDPR names the recipients or categories of recipients.",
            recommendation: ["Check that recipients or categories of recipients are named.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No recipients found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyRecipientsMissingRule;
