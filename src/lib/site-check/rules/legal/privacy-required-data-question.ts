import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasRequiredNote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyRequiredDataQuestionRule: RuleDefinition<LegalInput> = {
    basis: [art13("2 Buchstabe e")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasRequiredNote(page.text) ? undefined : ask({ url: page.url }))),
    fix: {
        change: {
            de: "Klären, ob Daten aufgrund von Gesetz oder Vertrag bereitgestellt werden müssen und was folgt, wenn sie fehlen, und den Hinweis dann in der Datenschutzerklärung ergänzen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether data has to be provided by law or contract and what follows if it is missing, then add the note to the privacy policy. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung enthält den Hinweis, oder es ist dokumentiert, dass keine Bereitstellungspflicht besteht.",
            en: "The privacy policy contains the note, or it is documented that no duty to provide data exists.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-required-data-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde keine Aussage gefunden, ob die Bereitstellung der Daten gesetzlich oder vertraglich vorgeschrieben ist und welche Folgen eine Nichtbereitstellung hätte. Art. 13 Abs. 2 Buchstabe e DSGVO nennt diese Angabe.",
            recommendation: [
                "Klären, ob Daten gesetzlich oder vertraglich bereitgestellt werden müssen, und den Hinweis dann ergänzen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zur Pflicht, Daten bereitzustellen, in der Datenschutzerklärung",
        },
        en: {
            observation:
                "No statement was found on `{url}` on whether providing the data is required by law or contract and what follows if it is not provided. Art. 13(2)(e) GDPR names this detail.",
            recommendation: ["Find out whether data has to be provided by law or contract and add the note if so.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Question about the duty to provide data in the privacy policy",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyRequiredDataQuestionRule;
