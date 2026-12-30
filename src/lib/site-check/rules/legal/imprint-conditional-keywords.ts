import type { LegalInput } from "@/lib/site-check/legal/input";
import { followUpWordsIn, ownText, sectorWordsIn } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintConditionalKeywordsRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 3, 5, 7 und 8")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const sectors = sectorWordsIn(ownText(page.parsed));

            return sectors.length === 0
                ? undefined
                : ask({ followUp: followUpWordsIn(page.text).join(", ") || "-", keywords: sectors.join(", "), url: page.url });
        }),
    fix: {
        change: {
            de: "Klären, ob zu den im Impressum genannten Tätigkeiten oder Berufen Zusatzangaben nötig sind, etwa Kammer, Berufsbezeichnung, Berufsregeln oder zuständige Aufsichtsbehörde, und sie im Impressum ergänzen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the activities or professions named in the imprint need additional details, for example chamber, professional title, professional rules or competent supervisory authority, and add them to the imprint. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Das Impressum enthält die Zusatzangaben, die für die genannten Tätigkeiten gelten, oder es ist dokumentiert, dass keine nötig sind.",
            en: "The imprint contains the additional details that apply to the named activities, or it is documented that none are needed.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-conditional-keywords",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommen die Wörter {keywords} vor. DDG § 5 Abs. 1 Nr. 3, 5 und 8 verlangen weitere Angaben bei zulassungspflichtigen Tätigkeiten, bei reglementierten Berufen und bei audiovisuellen Mediendiensten. Gefunden wurden dazu die Wörter {followUp}. Welche Berufe reglementiert sind, nennt das Gesetz nicht.",
            recommendation: [
                "Klären, ob eine dieser Angaben nötig ist, zum Beispiel Kammer, Berufsbezeichnung und berufsrechtliche Regeln oder die zuständige Aufsichtsbehörde.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zu Angaben für Berufe, Zulassung und Medien im Impressum",
        },
        en: {
            observation:
                "The words {keywords} appear on `{url}`. DDG § 5(1) nos. 3, 5 and 8 ask for further details for activities that need authorisation, for regulated professions and for audiovisual media services. The words found for this were {followUp}. The statute does not list which professions are regulated.",
            recommendation: [
                "Find out whether any of these details is needed, for example chamber, professional title and professional rules, or the competent supervisory authority.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about details for professions, authorisation and media in the imprint",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-imprint",
};

export default imprintConditionalKeywordsRule;
