import { isBannerShown } from "@/lib/site-check/capture/banner-shown";
import { truncateQuote } from "@/lib/site-check/message";
import { dsgvo, dsk, guarded, inPhase, notTested, planet49, STEP, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C04 of plan 003. A toggle or checkbox that was ticked before any interaction. A disabled toggle cannot be unticked
 * and usually stands for the basic function, so it is left out. Only a toggle inside a banner or a dialog counts: a
 * language switch or a filter elsewhere on the page says nothing about consent. The rule runs only when a banner was
 * recognised. When the banner was recognised but not on the page when it was read, and no switch was found, that is
 * `not-tested`: a page that was read before its banner appeared is not a page with no ticked switch.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const snapshots = inPhase(capture, "none", "first-load");
    const toggles = uniqueBy(
        snapshots.flatMap((snapshot) => snapshot.toggles),
        (toggle) => `${toggle.kind}|${toggle.label}`,
    ).filter((toggle) => toggle.isInBanner);

    if (toggles.length === 0 && !snapshots.some((snapshot) => isBannerShown(snapshot))) {
        return notTested(capture, "button-missing");
    }

    return toggles
        .filter((toggle) => toggle.isChecked && !toggle.isDisabled)
        .map((toggle): RuleResult => {
            return { state: "found", values: { kind: toggle.kind, label: truncateQuote(toggle.label) } };
        });
};

const preTickedToggle: RuleDefinition<ConsentCapture> = {
    basis: [dsgvo("Art. 4 Nr. 11"), dsk("Rz. 118"), planet49],
    evaluate: guarded({ banner: true, phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Gehört der Schalter zur Einwilligungsabfrage, ihn im Markup des Banners ungesetzt ausliefern, also ohne `checked`-Attribut und ohne voreingestellten Zustand im Skript, sodass erst ein Klick ihn setzt. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "If the switch belongs to the consent request, ship it unset in the banner markup, with no `checked` attribute and no preset state in the script, so that only a click sets it. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<input type="checkbox" id="purpose-statistics" name="purpose-statistics">',
                language: "html",
                note: { de: "Ohne `checked`-Attribut.", en: "No `checked` attribute." },
            },
        ],
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Beim ersten Öffnen des Banners ist kein Schalter und kein Kästchen vor einer Eingabe gesetzt.",
            en: "When the banner is first opened, no switch or checkbox is set before any input.",
        },
    },
    group: "consent",
    id: "consent-pre-ticked-toggle",
    kind: "measured",
    messages: {
        de: {
            observation: "Im Banner war der Schalter oder das Kästchen `{label}` (`{kind}`) vor jeder Eingabe schon gesetzt.",
            recommendation: `Gehört der Schalter zur Einwilligungsabfrage, ihn ungesetzt anbieten, sodass erst ein Klick ihn setzt. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Ein Schalter ist vor jeder Eingabe gesetzt",
        },
        en: {
            observation: "In the banner, the switch or checkbox `{label}` (`{kind}`) was already set before any input.",
            recommendation: `If the switch belongs to the consent request, offer it unset, so that only a click sets it. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "A switch is set before any input",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.choiceDesign,
};

export default preTickedToggle;
