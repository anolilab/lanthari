import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasAbroadMention } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { dsg19 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A question for the owner and never a finding: whether personal data is disclosed abroad cannot be read from the text of a page, so the rule asks
 * when the privacy policy has no mention of a state outside Switzerland at all.
 */
const privacyAbroadQuestionChRule: RuleDefinition<LegalInput> = {
    basis: [dsg19("Abs. 4")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasAbroadMention(page.text) ? undefined : ask({ url: page.url }))),
    fix: {
        change: {
            de: "Klären, ob Personendaten ins Ausland bekanntgegeben werden, etwa durch eingebundene Dienste mit Sitz oder Servern außerhalb der Schweiz. Wenn ja, in der Datenschutzerklärung den Staat nennen und gegebenenfalls die Garantien oder die Ausnahme. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether personal data is disclosed abroad, for example through embedded services based or hosted outside Switzerland. If it is, name the state in the privacy policy and, where applicable, the safeguards or the exception. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Es ist dokumentiert, ob Personendaten ins Ausland bekanntgegeben werden, und die Datenschutzerklärung nennt dann jeden Staat.",
            en: "It is documented whether personal data is disclosed abroad, and the privacy policy then names each state.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-abroad-question-ch",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Art. 19 Abs. 4 DSG nennt für den Fall, dass Personendaten ins Ausland bekanntgegeben werden, auch den Staat oder das internationale Organ und gegebenenfalls die Garantien oder die Anwendung einer Ausnahme. Auf `{url}` wurde per Textsuche kein Hinweis auf das Ausland, auf einen Staat außerhalb der Schweiz oder auf die EU gefunden. Ob Daten die Schweiz verlassen, etwa über eingebundene Dienste, kann eine Textsuche nicht sagen.",
            recommendation: [
                "Klären, ob Personendaten ins Ausland bekanntgegeben werden, und die Datenschutzerklärung danach prüfen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zur Bekanntgabe von Personendaten ins Ausland",
        },
        en: {
            observation:
                "Art. 19 para. 4 DSG names, where personal data is disclosed abroad, also the state or the international body and, where applicable, the safeguards or the use of an exception. No mention of abroad, of a state outside Switzerland or of the EU was found on `{url}` by text search. Whether data leaves Switzerland, for example through embedded services, cannot be said by a text search.",
            recommendation: ["Find out whether personal data is disclosed abroad and check the privacy policy accordingly.", KEYWORD_CHECK_SENTENCE.en].join(
                " ",
            ),
            title: "Question about the disclosure of personal data abroad",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "low",
    stepKey: "legal-privacy-ch",
};

export default privacyAbroadQuestionChRule;
