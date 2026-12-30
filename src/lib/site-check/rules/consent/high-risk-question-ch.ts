import { guarded, STEP } from "@/lib/site-check/rules/consent/shared";
import { processingBeforeChoice } from "@/lib/site-check/rules/consent/switzerland";
import { EDOEB_COOKIE_LEAFLET, edoebCookieLeaflet, edoebGuidance } from "@/lib/site-check/rules/legal/sources";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A question for the owner and never a finding. The commissioner's leaflet says that prior express consent is required when the processing can be
 * classed as «unexpected» or «with high risk» or concerns particularly sensitive personal data (`EDOEB_COOKIE_LEAFLET.explicit`). Whether a processing
 * is one of those depends on what the site does with the data, which no measurement shows. Asked when the browser stored something or contacted a
 * third-party host before any click, and not otherwise.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const processing = processingBeforeChoice(capture);

    return processing.count === 0 ? [] : [{ state: "owner-question", values: { count: processing.count, examples: processing.examples } }];
};

const highRiskQuestionCh: RuleDefinition<ConsentCapture> = {
    basis: [edoebCookieLeaflet, edoebGuidance],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Klären, ob die Bearbeitung durch das, was die Seite vor einer Entscheidung speichert oder lädt, als «unerwartet» oder als «mit hohem Risiko» gelten kann oder besonders schützenswerte Personendaten betrifft, und in diesem Fall die vorgängige, ausdrückliche Zustimmung prüfen, die der Beauftragte dafür erwartet. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether the processing by what the page stores or loads before a choice can count as «unerwartet» (unexpected) or «mit hohem Risiko» (high risk) or concerns particularly sensitive personal data, and if it does, look at the prior express consent that the commissioner expects for it. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Es ist dokumentiert, ob die Bearbeitung unerwartet, mit hohem Risiko oder mit besonders schützenswerten Personendaten verbunden ist, und für diesen Fall ist geklärt, ob eine vorgängige, ausdrückliche Zustimmung nötig ist.",
            en: "It is documented whether the processing is unexpected, high-risk or involves particularly sensitive personal data, and in that case it is settled whether prior express consent is needed.",
        },
    },
    group: "consent",
    id: "consent-high-risk-question-ch",
    kind: "owner-question",
    messages: {
        de: {
            observation: `Vor jedem Klick im Banner hat die Seite etwas auf dem Gerät gespeichert oder einen fremden Server kontaktiert, {count} Einträge, zum Beispiel \`{examples}\`. Das Merkblatt des Beauftragten sagt dazu „${EDOEB_COOKIE_LEAFLET.explicit}“ Ob das hier der Fall ist, hängt davon ab, was die Seite mit den Daten macht, und lässt sich aus der Messung nicht entscheiden. Das ist die Auslegung des Beauftragten, nicht der Wortlaut von Art. 45c FMG.`,
            recommendation: `Klären, ob die Bearbeitung als unerwartet oder als mit hohem Risiko eingestuft werden kann oder besonders schützenswerte Personendaten betrifft. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Frage zu unerwarteter oder risikoreicher Bearbeitung",
        },
        en: {
            observation: `Before any click in the banner, the page stored something on the device or contacted a third-party server, {count} entries, for example \`{examples}\`. The commissioner's leaflet says, in German, „${EDOEB_COOKIE_LEAFLET.explicit}“ Whether that is the case here depends on what the site does with the data and cannot be decided from the measurement. This is the commissioner's reading, not the wording of Art. 45c FMG.`,
            recommendation: `Find out whether the processing can be classed as unexpected or as high-risk or concerns particularly sensitive personal data. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "Question about unexpected or high-risk processing",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "low",
    stepKey: STEP.informationCh,
};

export default highRiskQuestionCh;
