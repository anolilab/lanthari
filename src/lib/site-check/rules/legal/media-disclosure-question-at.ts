import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, startGap } from "@/lib/site-check/rules/legal/shared";
import { medienG25 } from "@/lib/site-check/rules/legal/sources";
import { startPage } from "@/lib/site-check/scan/scan";
import type { LegalInput } from "@/lib/site-check/legal/input";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A question for the owner and never a finding: whether MedienG § 25 asks for more than the owner's name or firm and seat depends on what the site
 * says, and no search of a page can decide it. Asked once per check, on the start page, whenever the start page can be read.
 */
const mediaDisclosureQuestionAtRule: RuleDefinition<LegalInput> = {
    basis: [medienG25],
    evaluate: (input) => {
        const gap = startGap(input.http);

        return gap ? [gap] : [ask({ url: startPage(input.http)?.finalUrl ?? input.http.origin })];
    },
    fix: {
        change: {
            de: "Klären, ob die Seite nur den Betreiber und sein Angebot darstellt oder auf die öffentliche Meinungsbildung einwirkt, und danach die Angaben nach MedienG § 25 im Impressum ergänzen, die dafür vorgesehen sind. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the site only presents its owner and offer or influences public opinion, and add the details MedienG § 25 provides for it to the imprint. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Es ist dokumentiert, welche Angaben nach MedienG § 25 für die Seite gelten, und das Impressum enthält sie.",
            en: "It is documented which details under MedienG § 25 apply to the site, and the imprint contains them.",
        },
    },
    group: "legal-pages",
    id: "legal-media-disclosure-question-at",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "MedienG § 25 Abs. 1 verlangt vom Medieninhaber eines periodischen Mediums, die in den Abs. 2 bis 4 bezeichneten Angaben zu veröffentlichen, auf einer Website ständig leicht und unmittelbar auffindbar. Abs. 5 sieht für bestimmte Medien nur den Namen oder die Firma, gegebenenfalls den Unternehmensgegenstand, sowie den Wohnort oder den Sitz des Medieninhabers vor. Ob die Seite `{url}` dazu gehört, hängt von ihrem Inhalt ab und lässt sich aus dem Seitentext nicht entscheiden.",
            recommendation: [
                "Klären, ob die Seite nur den Betreiber und sein Angebot darstellt oder auf die öffentliche Meinungsbildung einwirkt, und danach die Angaben nach § 25 im Impressum prüfen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zur Offenlegung nach dem Mediengesetz",
        },
        en: {
            observation:
                "MedienG § 25(1) asks the owner of a periodical medium to publish the details named in paras. 2 to 4, on a website permanently and easily and directly findable. Para. 5 provides for certain media only the name or firm, where applicable the business purpose, and the residence or seat of the owner. Whether the site `{url}` is one of them depends on its content and cannot be decided from the page text.",
            recommendation: [
                "Find out whether the site only presents its owner and offer or influences public opinion, and check the details under § 25 in the imprint accordingly.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about the disclosure under the Media Act",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "low",
    stepKey: "legal-imprint-at",
};

export default mediaDisclosureQuestionAtRule;
