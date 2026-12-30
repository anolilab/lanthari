import type { LegalInput } from "@/lib/site-check/legal/input";
import { onDispute } from "@/lib/site-check/rules/legal/dispute";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask } from "@/lib/site-check/rules/legal/shared";
import { VSBG_36 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const disputeNoticeNotFoundRule: RuleDefinition<LegalInput> = {
    basis: [VSBG_36],
    evaluate: (input) => onDispute(input, (best) => (best ? undefined : ask({ url: input.http.origin })), true),
    fix: {
        change: {
            de: "Klären, ob die Website an Verbraucher verkauft, wie viele Personen beschäftigt sind und ob eine Pflicht oder Bereitschaft zur Teilnahme besteht, und danach den Hinweis im Impressum oder in den Bedingungen ergänzen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the site sells to consumers, how many people are employed and whether a duty or willingness to take part exists, then add the notice to the imprint or the terms. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Im Impressum oder in den Bedingungen steht ein Absatz zur Verbraucherschlichtung, oder es ist dokumentiert, warum keiner nötig ist.",
            en: "The imprint or the terms contain a paragraph on consumer arbitration, or it is documented why none is needed.",
        },
    },
    group: "legal-pages",
    id: "legal-dispute-notice-not-found",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf den gelesenen Seiten von `{url}` wurde kein Hinweis zur Verbraucherschlichtung gefunden. VSBG § 36 Abs. 1 verlangt von einem Unternehmer mit Webseite oder Allgemeinen Geschäftsbedingungen, Verbraucher zu informieren, ob er zur Teilnahme bereit oder verpflichtet ist. Ob das hier gilt, hängt davon ab, ob an Verbraucher verkauft wird. Nach Abs. 3 entfällt die Pflicht aus Abs. 1 Nr. 1 bei zehn oder weniger Beschäftigten am 31. Dezember des Vorjahres, die Pflicht aus Nr. 2 nicht.",
            recommendation: [
                "Klären, ob an Verbraucher verkauft wird, wie viele Personen beschäftigt sind und ob eine Pflicht oder Zusage zur Teilnahme besteht, und den Hinweis dann ins Impressum oder zu den Geschäftsbedingungen setzen. Das Gesetz enthält keine Mustertexte.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zum Hinweis auf die Verbraucherschlichtung",
        },
        en: {
            observation:
                "No notice on consumer arbitration was found on the pages read from `{url}`. VSBG § 36(1) asks a trader with a website or general terms to tell consumers whether they are willing or obliged to take part. Whether this applies depends on whether the site sells to consumers. Under subsection 3 the duty in subsection 1 no. 1 does not apply to employers with ten or fewer staff on 31 December of the previous year, the duty in no. 2 stays.",
            recommendation: [
                "Find out whether the site sells to consumers, how many people are employed and whether a duty or a commitment to take part exists, and then put the notice in the imprint or the terms. The statute contains no model wording.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about the consumer arbitration notice",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-disputes",
};

export default disputeNoticeNotFoundRule;
