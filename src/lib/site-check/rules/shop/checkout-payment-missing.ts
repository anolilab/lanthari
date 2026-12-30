import { checkoutStart } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, missing, STEP } from "@/lib/site-check/rules/shop/shared";
import { parseHtml } from "@/lib/site-check/scan/html";
import { PAYMENT_METHODS } from "@/lib/site-check/shop/patterns";
import { fold } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH07 (payment). BGB § 312j Abs. 1: at the latest at the start of the order process, state clearly which payment
 * methods are accepted. The start is the first two snapshots of the set (cart and first step). Needs a checkout.
 */

const checkoutPaymentMissing: RuleDefinition<ShopScan> = {
    basis: [bgb("312j", "§ 312j Abs. 1")],
    evaluate: (input) => {
        const stopped = gate(input, { checkout: true });

        if (stopped) {
            return stopped;
        }

        const start = checkoutStart(input);

        if (start.length === 0) {
            return [{ state: "not-tested", values: { reason: "no-checkout" } }];
        }

        return start.some((snapshot) => PAYMENT_METHODS.test(fold(parseHtml(snapshot.html).text))) ? [] : [missing({ url: start[0]?.url ?? "" })];
    },
    fix: {
        change: {
            de: "Am Anfang des Bestellvorgangs, spätestens im Warenkorb oder im ersten Schritt, im Seitentext klar und deutlich angeben, welche Zahlungsmittel akzeptiert werden. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "At the start of the order process, at the latest in the cart or the first step, state clearly in the page text which payment methods are accepted. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Der Warenkorb oder der erste Schritt des Bestellvorgangs nennt im sichtbaren Text die akzeptierten Zahlungsmittel.",
            en: "The cart or the first step of the order process names the accepted payment methods in its visible text.",
        },
    },
    group: "shop",
    id: "shop-checkout-payment-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Am Anfang des gelesenen Bestellvorgangs, ab `{url}`, wurde kein Hinweis auf die akzeptierten Zahlungsmittel gefunden.",
            recommendation: "Spätestens zu Beginn des Bestellvorgangs klar und deutlich angeben, welche Zahlungsmittel akzeptiert werden.",
            title: "Zu Beginn des Bestellvorgangs sind keine Zahlungsmittel genannt",
        },
        en: {
            observation: "At the start of the order process read, from `{url}`, no notice about the accepted payment methods was found.",
            recommendation: "At the latest at the start of the order process, state clearly and prominently which payment methods are accepted.",
            title: "No payment methods are named at the start of the order process",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.order,
};

export default checkoutPaymentMissing;
