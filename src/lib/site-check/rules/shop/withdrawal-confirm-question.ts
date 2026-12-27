import { truncateQuote } from "@/lib/site-check/message";
import { stepSnapshots } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import { WITHDRAWAL_CONFIRM_WORDS, WITHDRAWAL_WORD } from "@/lib/site-check/shop/patterns";
import { labelKey } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH14. BGB § 356a Abs. 3: the confirmation function is labelled "Widerruf bestätigen" or an equally clear
 * wording. Read from the snapshot of the withdrawal step when the set holds one, found by its address or a heading. The
 * step is never reached by this check, so a set without it is `not-tested`. Needs a checkout.
 */

const withdrawalConfirmQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("356a", "§ 356a Abs. 3")],
    evaluate: (input) => {
        const stopped = gate(input, { checkout: true, skipWhen: [["concludesOnline", "no"]] });

        if (stopped) {
            return stopped;
        }

        const steps = stepSnapshots(input, WITHDRAWAL_WORD);

        if (steps.length === 0) {
            return [{ state: "not-tested", values: { reason: "no-legal-page" } }];
        }

        if (steps.some((step) => step.buttons.some((button) => labelKey(button.text) === WITHDRAWAL_CONFIRM_WORDS))) {
            return [];
        }

        return steps.slice(0, 1).map((step) => question({ label: truncateQuote(step.buttons.map((button) => button.text).join(" / ")) || "–", url: step.url }));
    },
    fix: {
        change: {
            de: "Auf dem Schritt zum Widerruf die Schaltfläche zum Bestätigen mit „Widerruf bestätigen“ beschriften oder die vorhandene Beschriftung rechtlich prüfen lassen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the withdrawal step, label the button for confirming “Widerruf bestätigen”, or have the existing label reviewed legally. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: '<button type="submit">Widerruf bestätigen</button>', language: "html" }],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Auf dem Schritt zum Widerruf trägt die Schaltfläche zum Bestätigen den Text „Widerruf bestätigen“ oder eine rechtlich geprüfte Beschriftung.",
            en: "On the withdrawal step, the button for confirming reads “Widerruf bestätigen” or a legally reviewed label.",
        },
    },
    group: "shop",
    id: "shop-withdrawal-confirm-question",
    kind: "owner-question",
    messages: {
        de: {
            observation: "Auf dem Schritt zum Widerruf `{url}` gibt es keine Schaltfläche „Widerruf bestätigen“. Die Schaltflächen dort heißen „{label}“.",
            recommendation:
                "Das Gesetz verlangt eine Schaltfläche „Widerruf bestätigen“ oder eine gleichbedeutende, eindeutige Formulierung. Ob die vorhandene Beschriftung gleichbedeutend ist, ist eine rechtliche Frage. Wurde sie geprüft?",
            title: "Offene Frage zur Bestätigung des Widerrufs",
        },
        en: {
            observation: "On the withdrawal step `{url}` there is no button “Widerruf bestätigen”. The buttons there read “{label}”.",
            recommendation:
                "The statute asks for a button “Widerruf bestätigen” or an equivalent, unambiguous wording. Whether the existing label is equivalent is a legal question. Has it been checked?",
            title: "Open question about the confirmation of the withdrawal",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.withdrawalFunction,
};

export default withdrawalConfirmQuestion;
