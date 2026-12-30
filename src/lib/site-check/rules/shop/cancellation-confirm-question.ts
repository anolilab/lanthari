import { truncateQuote } from "@/lib/site-check/message";
import { stepSnapshots } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import { CANCELLATION_CONFIRM_WORDS, CANCELLATION_WORD } from "@/lib/site-check/shop/patterns";
import { labelKey } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH15. BGB § 312k Abs. 2: the cancellation button leads to a confirmation page with a button labelled "jetzt
 * kündigen" or an equivalent. Read from the snapshot of that page when the set holds one, found by its address or a
 * heading. The page is never reached by this check, so a set without it is `not-tested`. Needs a checkout.
 */

const cancellationConfirmQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("312k", "§ 312k Abs. 2")],
    evaluate: (input) => {
        const stopped = gate(input, { checkout: true, subscription: true });

        if (stopped) {
            return stopped;
        }

        const steps = stepSnapshots(input, CANCELLATION_WORD);

        if (steps.length === 0) {
            return [{ state: "not-tested", values: { reason: "no-legal-page" } }];
        }

        if (steps.some((step) => step.buttons.some((button) => labelKey(button.text) === CANCELLATION_CONFIRM_WORDS))) {
            return [];
        }

        return steps.slice(0, 1).map((step) => question({ label: truncateQuote(step.buttons.map((button) => button.text).join(" / ")) || "–", url: step.url }));
    },
    fix: {
        change: {
            de: "Auf der Bestätigungsseite zum Kündigen die Schaltfläche mit „jetzt kündigen“ beschriften oder die vorhandene Beschriftung rechtlich prüfen lassen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the cancellation confirmation page, label the button “jetzt kündigen”, or have the existing label reviewed legally. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: '<button type="submit">jetzt kündigen</button>', language: "html" }],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Auf der Bestätigungsseite trägt die Schaltfläche zum Kündigen den Text „jetzt kündigen“ oder eine rechtlich geprüfte Beschriftung.",
            en: "On the confirmation page, the button for cancelling reads “jetzt kündigen” or a legally reviewed label.",
        },
    },
    group: "shop",
    id: "shop-cancellation-confirm-question",
    kind: "owner-question",
    messages: {
        de: {
            observation: "Auf der Bestätigungsseite zum Kündigen `{url}` gibt es keine Schaltfläche „jetzt kündigen“. Die Schaltflächen dort heißen „{label}“.",
            recommendation:
                "Das Gesetz verlangt auf der Bestätigungsseite eine Schaltfläche „jetzt kündigen“ oder eine entsprechende eindeutige Formulierung. Ob die vorhandene Beschriftung entspricht, ist eine rechtliche Frage. Wurde sie geprüft?",
            title: "Offene Frage zur Bestätigung der Kündigung",
        },
        en: {
            observation: "On the cancellation confirmation page `{url}` there is no button “jetzt kündigen”. The buttons there read “{label}”.",
            recommendation:
                "The statute asks for a button “jetzt kündigen” or a corresponding unambiguous wording on the confirmation page. Whether the existing label corresponds is a legal question. Has it been checked?",
            title: "Open question about the confirmation of the cancellation",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.cancellation,
};

export default cancellationConfirmQuestion;
