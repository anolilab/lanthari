import { truncateQuote } from "@/lib/site-check/message";
import { isVagueOrderLabel, orderButtons } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import { ORDER_BUTTON_WORDS } from "@/lib/site-check/shop/patterns";
import { labelKey } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH13 (other labels). BGB § 312j Abs. 3 allows "zahlungspflichtig bestellen" or "eine entsprechende eindeutige
 * Formulierung" and nothing else on the button. A label that is neither the statute's words nor one of the labels
 * `shop-order-button-vague` flags is a question: whether it corresponds, or whether extra words make it too much, is a
 * legal call. Needs a checkout.
 */

const orderButtonLabelQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("312j", "§ 312j Abs. 3")],
    evaluate: (input) => {
        const stopped = gate(input, { checkout: true });

        if (stopped) {
            return stopped;
        }

        const buttons = orderButtons(input);

        if (buttons === undefined) {
            return [{ state: "not-tested", values: { reason: "no-order-button" } }];
        }

        if (buttons.labels.some((label) => labelKey(label) === ORDER_BUTTON_WORDS)) {
            return [];
        }

        return buttons.labels.filter((label) => !isVagueOrderLabel(label)).map((label) => question({ label: truncateQuote(label), url: buttons.url }));
    },
    fix: {
        change: {
            de: "Im HTML die Bestellschaltfläche des letzten Schritts nur mit „zahlungspflichtig bestellen“ beschriften oder die vorhandene Beschriftung rechtlich prüfen lassen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the HTML, label the order button of the last step with “zahlungspflichtig bestellen” only, or have the existing label reviewed legally. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Quelltext des letzten Bestellschritts trägt die Bestellschaltfläche den Text „zahlungspflichtig bestellen“ ohne weiteren Text, oder eine rechtlich geprüfte Beschriftung.",
            en: "In the source of the last order step, the order button reads “zahlungspflichtig bestellen” with no other text, or a legally reviewed label.",
        },
    },
    group: "shop",
    id: "shop-order-button-label-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf dem letzten gelesenen Schritt des Bestellvorgangs `{url}` ist eine Schaltfläche mit „{label}“ beschriftet. Der Wortlaut „zahlungspflichtig bestellen“ allein kommt nicht vor.",
            recommendation:
                "Das Gesetz erlaubt auf der Schaltfläche nur „zahlungspflichtig bestellen“ oder eine entsprechende eindeutige Formulierung. Ob diese Beschriftung entspricht, ist eine rechtliche Frage. Wurde sie geprüft?",
            title: "Offene Frage zur Beschriftung der Bestellschaltfläche",
        },
        en: {
            observation:
                "On the last read step of the order process `{url}`, a button is labelled “{label}”. The wording “zahlungspflichtig bestellen” alone does not appear.",
            recommendation:
                "The statute allows nothing on the button but “zahlungspflichtig bestellen” or a corresponding unambiguous wording. Whether this label corresponds is a legal question. Has it been checked?",
            title: "Open question about the label of the order button",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.order,
};

export default orderButtonLabelQuestion;
