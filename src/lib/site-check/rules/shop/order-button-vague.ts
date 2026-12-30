import { truncateQuote } from "@/lib/site-check/message";
import { isVagueOrderLabel, orderButtons } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, seen, STEP } from "@/lib/site-check/rules/shop/shared";
import { ORDER_BUTTON_WORDS } from "@/lib/site-check/shop/patterns";
import { labelKey } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH13. BGB § 312j Abs. 3: the order button carries nothing but "zahlungspflichtig bestellen" or a corresponding
 * unambiguous wording. The research note names "Weiter", "Bestellen" and "Jetzt kaufen" as labels to flag for review; those
 * three are the list here, and any other label is a question (`shop-order-button-label-question`). Needs a checkout.
 */

const orderButtonVague: RuleDefinition<ShopScan> = {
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

        return buttons.labels.filter((label) => isVagueOrderLabel(label)).map((label) => seen({ label: truncateQuote(label), url: buttons.url }));
    },
    fix: {
        change: {
            de: "Im HTML die Bestellschaltfläche des letzten Schritts mit „zahlungspflichtig bestellen“ statt mit einer Beschriftung wie „Weiter“, „Bestellen“ oder „Jetzt kaufen“ beschriften. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the HTML, label the order button of the last step “zahlungspflichtig bestellen” instead of a label such as “Weiter”, “Bestellen” or “Jetzt kaufen”. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Quelltext des letzten Bestellschritts trägt die Bestellschaltfläche den Text „zahlungspflichtig bestellen“ oder eine rechtlich geprüfte Beschriftung.",
            en: "In the source of the last order step, the order button reads “zahlungspflichtig bestellen” or a legally reviewed label.",
        },
    },
    group: "shop",
    id: "shop-order-button-vague",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf dem letzten gelesenen Schritt des Bestellvorgangs `{url}` ist eine Schaltfläche mit „{label}“ beschriftet, nicht mit „zahlungspflichtig bestellen“.",
            recommendation:
                "Das Gesetz nennt für die Schaltfläche „zahlungspflichtig bestellen“ oder eine entsprechende eindeutige Formulierung. Eine Beschriftung wie „{label}“ sollte rechtlich geprüft werden.",
            title: "Eine Bestellschaltfläche trägt eine Beschriftung, die zur rechtlichen Prüfung ansteht",
        },
        en: {
            observation: "On the last read step of the order process `{url}`, a button is labelled “{label}”, not “zahlungspflichtig bestellen”.",
            recommendation:
                "The statute names “zahlungspflichtig bestellen” or a corresponding unambiguous wording for the button. A label such as “{label}” should be reviewed legally.",
            title: "An order button carries a label that is up for legal review",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.order,
};

export default orderButtonVague;
