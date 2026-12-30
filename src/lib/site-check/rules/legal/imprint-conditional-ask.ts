import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasProfessionDetails, ownText, sectorWordsIn } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintConditionalAskRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 3, 5, 7 und 8")],
    evaluate: (input) => onPage(input, "imprint", (page) => (sectorWordsIn(ownText(page.parsed)).length === 0 && !hasProfessionDetails(page.text) ? ask({ url: page.url }) : undefined)),
    fix: {
        change: {
            de: "Klären, ob die Tätigkeit genehmigungspflichtig oder ein reglementierter Beruf ist, ob eine Abwicklung läuft oder ob audiovisuelle Mediendienste angeboten werden, und die dazugehörigen Angaben im Impressum ergänzen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the activity needs authorisation, is a regulated profession, is in winding-up or offers audiovisual media services, and add the matching details to the imprint. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Das Impressum enthält die Zusatzangaben, die auf die Tätigkeit zutreffen, oder es ist dokumentiert, dass keine zutreffen.",
            en: "The imprint contains the additional details that apply to the activity, or it is documented that none apply.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-conditional-ask",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "DDG § 5 Abs. 1 Nr. 3, 5, 7 und 8 gelten nur für zulassungspflichtige Tätigkeiten, reglementierte Berufe, Gesellschaften in Abwicklung und audiovisuelle Mediendienste. Auf `{url}` wurde kein Hinweis darauf gefunden. Ob eine dieser Angaben nötig ist, lässt sich aus dem Seitentext nicht erkennen.",
            recommendation: ["Klären, ob die Tätigkeit zu einer dieser Gruppen gehört, und die Angaben dann ergänzen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Frage zu den Angaben, die nur für bestimmte Anbieter gelten",
        },
        en: {
            observation:
                "DDG § 5(1) nos. 3, 5, 7 and 8 apply only to activities that need authorisation, regulated professions, companies in winding-up and audiovisual media services. No hint of any of them was found on `{url}`. The page text cannot show whether one of these details is needed.",
            recommendation: ["Find out whether the activity belongs to one of these groups and add the details if so.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Question about the details that apply to certain providers only",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-imprint",
};

export default imprintConditionalAskRule;
