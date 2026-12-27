import { closing } from "@/lib/site-check/rules/consent/austria";
import rejectFirstLayer from "@/lib/site-check/rules/consent/reject-first-layer";
import { STEP } from "@/lib/site-check/rules/consent/shared";
import { dsbDecision, tkg165 } from "@/lib/site-check/rules/legal/sources";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The Austrian counterpart of `consent-reject-first-layer`: the same reading of the banner's first layer (only the banner's own buttons, a button
 * recognised as a reject by its text). The decision it rests on, one of the data protection authority of 2023-09-19, names an option that is
 * "optisch gleichwertig" and can close the banner without consent. This rule finds a reject button by its label. It does not judge how the buttons
 * look, and it does not recognise an option that only closes the banner, so a banner with one of those is reported and the text says so.
 */
const rejectFirstLayerAt: RuleDefinition<ConsentCapture> = {
    basis: [dsbDecision("order-4b"), tkg165],
    evaluate: rejectFirstLayer.evaluate,
    fix: {
        change: {
            de: "Auf der ersten Ebene des Banners neben `Akzeptieren` eine Option anbieten, die den Banner ohne Einwilligung schließt, etwa `Ablehnen`, und sie optisch gleichwertig zum Akzeptieren darstellen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the first layer of the banner, offer next to `Accept` an option that closes the banner without consent, such as `Reject`, and show it as visually equal to accepting. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Auf der ersten Ebene des Banners steht neben dem Akzeptieren eine Option zum Ablehnen oder zum Schließen ohne Einwilligung, und beide sind gleich auffällig gestaltet.",
            en: "The first layer of the banner shows, next to accepting, an option to reject or to close without consent, and both look equally prominent.",
        },
    },
    group: "consent",
    id: "consent-reject-first-layer-at",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Neben `{acceptLabel}` wurde auf der ersten Ebene des Banners keine Schaltfläche gefunden, die sich nach ihrem Text als Ablehnen lesen lässt. Gezählte Schritte zum Akzeptieren {acceptClicks}, zum Ablehnen {rejectClicks}. Spruchpunkt 4 b einer Entscheidung der Datenschutzbehörde vom 19.09.2023 (GZ 2023-0.632.875) nennt auf der ersten Ebene neben „Akzeptieren“ eine „optisch gleichwertige Option“, um den Cookie-Banner „ohne Abgabe einer Einwilligung zu schließen“, etwa „Ablehnen“ oder „Schließen des Cookie-Banners ohne Einwilligung“.",
            recommendation: `Prüfen, ob die erste Ebene des Banners eine solche Option neben dem Akzeptieren bietet. Gesucht wird nur nach dem Text der Schaltflächen. Ob eine Option optisch gleichwertig ist, wird hier nicht beurteilt, und ein Schließen ohne Einwilligung erkennt die Regel nicht. Die Regel stützt sich auf diese eine Entscheidung, die keine gefestigte Praxis zeigt. ${closing("de")}`,
            title: "Auf der ersten Ebene des Banners wurde kein Ablehnen gefunden",
        },
        en: {
            observation:
                "Next to `{acceptLabel}`, no button that reads as a reject by its text was found on the first layer of the banner. Steps counted to accept {acceptClicks}, to reject {rejectClicks}. Order 4 b of a decision of the data protection authority of 19 September 2023 (GZ 2023-0.632.875) names on the first layer, next to „Akzeptieren“, a „optisch gleichwertige Option“ to close the cookie banner „ohne Abgabe einer Einwilligung“, such as „Ablehnen“ or „Schließen des Cookie-Banners ohne Einwilligung“.",
            recommendation: `Check whether the first layer of the banner offers such an option next to accepting. Only the text of the buttons is searched. Whether an option is visually equal is not judged here, and the rule does not recognise closing without consent. It rests on this one decision, which does not show settled practice. ${closing("en")}`,
            title: "No reject option was found on the first layer of the banner",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "medium",
    stepKey: STEP.choiceDesign,
};

export default rejectFirstLayerAt;
