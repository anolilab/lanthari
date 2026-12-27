import { classifyBannerButton } from "@/lib/site-check/consent/labels";
import { truncateQuote } from "@/lib/site-check/message";
import { dsk, guarded, isFirstLayer, notTested, STEP } from "@/lib/site-check/rules/consent/shared";
import type { CapturedButton, ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C05 of plan 003. Whether a button to reject is on the first layer of the banner next to the one to accept, and the
 * clicks the banner runner counted to each. The button kind comes from the label classifier, so the detection is a
 * heuristic and an absent reject button is reported as `not-found-by-text-search`, never as a missing one. It needs the reject state: when that state could not be captured because no reject button could be used,
 * the result is `not-tested` with that reason and not a finding. Without an accept button on the first layer there is
 * nothing to compare with, so that is `not-tested` as well. So is a banner that was recognised but not read (`readBannerButtons`): a button elsewhere on the page says nothing about it.
 */
const evaluate = (capture: ConsentCapture, read: CapturedButton[]): RuleResult[] => {
    const buttons = read.filter((button) => isFirstLayer(button));
    const accept = buttons.find((button) => classifyBannerButton(button.text) === "accept");

    if (accept === undefined) {
        return notTested(capture, "button-missing");
    }

    if (buttons.some((button) => classifyBannerButton(button.text) === "reject")) {
        return [];
    }

    return [
        {
            state: "not-found-by-text-search",
            values: {
                acceptClicks: capture.banner.acceptClicks ?? "?",
                acceptLabel: truncateQuote(accept.text),
                rejectClicks: capture.banner.rejectClicks ?? "?",
            },
        },
    ];
};

const rejectFirstLayer: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 124, 48, 58-60")],
    evaluate: guarded({ banner: true, bannerRead: true, phases: [["none", "first-load"]], states: ["none", "reject"] }, evaluate),
    fix: {
        change: {
            de: "Auf der ersten Ebene des Banners neben `Akzeptieren` eine Schaltfläche zum Ablehnen anbieten, die nicht mehr Klicks braucht als das Akzeptieren. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the first layer of the banner, offer a button to reject next to `Accept` that takes no more clicks than accepting. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Auf der ersten Ebene des Banners steht eine Schaltfläche zum Ablehnen, und Ablehnen braucht nicht mehr Klicks als Akzeptieren.",
            en: "The first layer of the banner shows a button to reject, and rejecting takes no more clicks than accepting.",
        },
    },
    group: "consent",
    id: "consent-reject-first-layer",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Neben `{acceptLabel}` wurde auf der ersten Ebene des Banners keine Schaltfläche zum Ablehnen gefunden. Gezählte Schritte zum Akzeptieren {acceptClicks}, zum Ablehnen {rejectClicks}. Die Schaltflächen werden nach ihrem Text zugeordnet.",
            recommendation: `Prüfen, ob das Ablehnen auf der ersten Ebene möglich sein sollte, besonders wenn der Banner den Inhalt verdeckt. Es sollte nicht mehr Klicks brauchen als das Akzeptieren. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Auf der ersten Ebene des Banners wurde kein Ablehnen gefunden",
        },
        en: {
            observation:
                "Next to `{acceptLabel}`, no button to reject was found on the first layer of the banner. Steps counted to accept {acceptClicks}, to reject {rejectClicks}. Buttons are assigned by their text.",
            recommendation: `Check whether rejecting should be possible on the first layer, especially when the banner covers the content. It should not take more clicks than accepting. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "No reject option was found on the first layer of the banner",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.choiceDesign,
};

export default rejectFirstLayer;
