import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasRecipientsCh } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { dsg19 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Swiss counterpart of `legal-privacy-recipients-missing`: the same search with the words the Swiss act uses added, and DSG Art. 19 Abs. 2 Bst. c as the basis. */
const privacyRecipientsMissingChRule: RuleDefinition<LegalInput> = {
    basis: [dsg19("Abs. 2 Bst. c")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasRecipientsCh(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung die Empfänger oder Kategorien von Empfängern nennen, denen Personendaten bekanntgegeben werden, etwa Hosting-Anbieter und Auftragsbearbeiter. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the recipients or categories of recipients to whom personal data is disclosed, for example hosting providers and processors. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt Empfänger oder Empfängerkategorien.",
            en: "The privacy policy names recipients or categories of recipients.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-recipients-missing-ch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt keines der Wörter Empfänger, Auftragsverarbeiter, Auftragsbearbeiter, Dienstleister, Hosting, Weitergabe oder Bekanntgabe vor. Art. 19 Abs. 2 Bst. c DSG nennt gegebenenfalls die Empfängerinnen und Empfänger oder die Kategorien von Empfängerinnen und Empfängern, denen Personendaten bekanntgegeben werden.",
            recommendation: [
                "Prüfen, ob Empfänger oder Kategorien von Empfängern genannt sind, falls Personendaten bekanntgegeben werden.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "In der Datenschutzerklärung wurden keine Empfänger per Textsuche gefunden",
        },
        en: {
            observation:
                "None of the words recipient, processor, service provider, hosting, disclosure or similar ones appears on `{url}`. Art. 19 para. 2 let. c DSG names, where applicable, the recipients or the categories of recipients to whom personal data is disclosed.",
            recommendation: ["Check that recipients or categories of recipients are named if personal data is disclosed.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No recipients found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "medium",
    stepKey: "legal-privacy-ch",
};

export default privacyRecipientsMissingChRule;
