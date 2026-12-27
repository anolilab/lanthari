import { truncateQuote } from "@/lib/site-check/message";
import { firstLabels, withdrawalControls } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH04 (label). BGB § 356a Abs. 1 allows "Vertrag widerrufen" or "einer anderen gleichbedeutenden eindeutigen
 * Formulierung". Which other wording is equivalent is a legal question, so only the statute's own words count as a match
 * and every other label about withdrawal becomes a question.
 */

const withdrawalFunctionLabelQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("356a", "§ 356a Abs. 1")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["concludesOnline", "no"]] });

        if (stopped) {
            return stopped;
        }

        const controls = withdrawalControls(input);

        return controls.some((control) => control.match === "exact")
            ? []
            : firstLabels(controls, "other").map((control) => question({ label: truncateQuote(control.label), url: control.url }));
    },
    fix: {
        change: {
            de: "Im HTML den Link oder die Schaltfläche zum Widerruf mit „Vertrag widerrufen“ beschriften oder die vorhandene Beschriftung rechtlich prüfen lassen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the HTML, label the link or button for withdrawal “Vertrag widerrufen”, or have the existing label reviewed legally. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: '<a href="/widerruf">Vertrag widerrufen</a>', language: "html" }],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Quelltext trägt der Link oder die Schaltfläche zum Widerruf den Text „Vertrag widerrufen“ oder eine rechtlich geprüfte Beschriftung.",
            en: "In the page source, the link or button for withdrawal reads “Vertrag widerrufen” or a legally reviewed label.",
        },
    },
    group: "shop",
    id: "shop-withdrawal-function-label-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht ein Link oder eine Schaltfläche zum Widerruf mit der Beschriftung „{label}“. Der Wortlaut „Vertrag widerrufen“ kommt nicht vor.",
            recommendation:
                "Das Gesetz lässt „Vertrag widerrufen“ oder eine gleichbedeutende, eindeutige Formulierung zu. Ob diese Beschriftung gleichbedeutend ist, ist eine rechtliche Frage. Wurde sie geprüft?",
            title: "Offene Frage zur Beschriftung der Widerrufsfunktion",
        },
        en: {
            observation: "At `{url}` there is a link or button for withdrawal labelled “{label}”. The wording “Vertrag widerrufen” does not appear.",
            recommendation:
                "The statute allows “Vertrag widerrufen” or an equivalent, unambiguous wording. Whether this label is equivalent is a legal question. Has it been checked?",
            title: "Open question about the label of the withdrawal function",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.withdrawalFunction,
};

export default withdrawalFunctionLabelQuestion;
