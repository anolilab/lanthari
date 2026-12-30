import { classifyBannerButton } from "@/lib/site-check/consent/labels";
import { truncateQuote } from "@/lib/site-check/message";
import { dsk, guarded, STEP, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { CapturedButton, ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C07 of plan 003. A first-layer button whose label offers settings and rejecting in one, such as the label the DSK
 * names as not enough (Rz. 137). The classifier calls such a button `settings`; the rule keeps those whose label also
 * has a word for rejecting. A heuristic over a short list of German and English words: a label in another wording is
 * not seen. Only a button inside a banner or a dialog counts for knowing that the banner was read: a menu or a search
 * button elsewhere on the page says nothing about it. When the banner was recognised but was not on the page when it was
 * read, and none of its buttons was found, that is `not-tested`.
 */

const SETTINGS_WORD = /einstellung|anpassen|verwalten|settings|customi[sz]e|manage|preferences|options|optionen/i;
const REJECT_WORD = /ablehn|verweiger|reject|decline|deny|refuse/i;

const evaluate = (_capture: ConsentCapture, buttons: CapturedButton[]): RuleResult[] =>
    uniqueBy(
        buttons.filter(
            (button) =>
                button.layer !== "second" &&
                classifyBannerButton(button.text) === "settings" &&
                SETTINGS_WORD.test(button.text) &&
                REJECT_WORD.test(button.text),
        ),
        (button) => button.text,
    ).map((button): RuleResult => {
        return { state: "found", values: { label: truncateQuote(button.text) } };
    });

const rejectLabelAmbiguous: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 137, 47, 49")],
    evaluate: guarded({ banner: true, bannerRead: true, phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Das Ablehnen als eigene Schaltfläche auf der ersten Ebene des Banners mit eindeutigem Text anbieten, etwa „Weiter ohne Einwilligung“, und die Einstellungen davon getrennt halten. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Offer rejecting as a button of its own on the first layer of the banner with a clear text, such as “Continue without consent”, and keep the settings apart from it. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Auf der ersten Ebene des Banners gibt es eine Schaltfläche, deren Text nur das Ablehnen nennt, und eine getrennte Schaltfläche für die Einstellungen.",
            en: "The first layer of the banner has a button whose text names only rejecting, and a separate button for the settings.",
        },
    },
    group: "consent",
    id: "consent-reject-label",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Die Schaltfläche `{label}` auf der ersten Ebene nennt Einstellungen und Ablehnen in einem Text. Die Zuordnung geschieht nach einer kurzen Wortliste.",
            recommendation: `Prüfen, ob das Ablehnen eine eigene, eindeutig benannte Schaltfläche sein sollte, etwa „Weiter ohne Einwilligung“. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Die Schaltfläche zum Ablehnen ist nicht eindeutig benannt",
        },
        en: {
            observation: "The button `{label}` on the first layer names settings and rejecting in one text. The assignment follows a short list of words.",
            recommendation: `Check whether rejecting should be a button of its own with a clear name, such as “Continue without consent”. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "The reject button is not named clearly",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.choiceDesign,
};

export default rejectLabelAmbiguous;
