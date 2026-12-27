import { truncateQuote } from "@/lib/site-check/message";
import { cancellationControls, firstLabels } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH06 (label). BGB § 312k Abs. 2 names the label "Verträge hier kündigen" or "einer entsprechenden eindeutigen
 * Formulierung" and "nichts anderem". Only the statute's own words count as a match; any other label that is about
 * cancelling becomes a question.
 */

const cancellationButtonLabelQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("312k", "§ 312k Abs. 2")],
    evaluate: (input) => {
        const stopped = gate(input, { subscription: true });

        if (stopped) {
            return stopped;
        }

        const controls = cancellationControls(input);

        return controls.some((control) => control.match === "exact")
            ? []
            : firstLabels(controls, "other").map((control) => question({ label: truncateQuote(control.label), url: control.url }));
    },
    fix: {
        change: {
            de: "Im HTML den Link oder die Schaltfläche zum Kündigen mit „Verträge hier kündigen“ beschriften oder die vorhandene Beschriftung rechtlich prüfen lassen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the HTML, label the link or button for cancelling “Verträge hier kündigen”, or have the existing label reviewed legally. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: '<a href="/kuendigen">Verträge hier kündigen</a>', language: "html" }],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Quelltext trägt der Link oder die Schaltfläche zum Kündigen den Text „Verträge hier kündigen“ ohne weiteren Text, oder eine rechtlich geprüfte Beschriftung.",
            en: "In the page source, the link or button for cancelling reads “Verträge hier kündigen” with no other text, or a legally reviewed label.",
        },
    },
    group: "shop",
    id: "shop-cancellation-button-label-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht ein Link oder eine Schaltfläche zum Kündigen mit der Beschriftung „{label}“. Der Wortlaut „Verträge hier kündigen“ kommt nicht vor.",
            recommendation:
                "Das Gesetz verlangt „Verträge hier kündigen“ oder eine entsprechende eindeutige Formulierung, ohne weiteren Text. Ob diese Beschriftung entspricht, ist eine rechtliche Frage. Wurde sie geprüft?",
            title: "Offene Frage zur Beschriftung der Kündigungsschaltfläche",
        },
        en: {
            observation: "At `{url}` there is a link or button for cancelling labelled “{label}”. The wording “Verträge hier kündigen” does not appear.",
            recommendation:
                "The statute asks for “Verträge hier kündigen” or a corresponding unambiguous wording, with no other text. Whether this label corresponds is a legal question. Has it been checked?",
            title: "Open question about the label of the cancellation button",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.cancellation,
};

export default cancellationButtonLabelQuestion;
