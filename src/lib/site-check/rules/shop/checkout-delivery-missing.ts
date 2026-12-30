import { checkoutStart } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, missing, STEP } from "@/lib/site-check/rules/shop/shared";
import { parseHtml } from "@/lib/site-check/scan/html";
import { DELIVERY_AREA } from "@/lib/site-check/shop/patterns";
import { fold } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH07 (delivery). BGB § 312j Abs. 1: at the latest at the start of the order process, state clearly whether
 * delivery restrictions exist. The start is the first two snapshots of the flow. Needs a checkout.
 */

const checkoutDeliveryMissing: RuleDefinition<ShopScan> = {
    basis: [bgb("312j", "§ 312j Abs. 1")],
    evaluate: (input) => {
        const stopped = gate(input, { checkout: true, skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const start = checkoutStart(input);

        if (start.length === 0) {
            return [{ state: "not-tested", values: { reason: "no-checkout" } }];
        }

        return start.some((snapshot) => DELIVERY_AREA.test(fold(parseHtml(snapshot.html).text))) ? [] : [missing({ url: start[0]?.url ?? "" })];
    },
    fix: {
        change: {
            de: "Am Anfang des Bestellvorgangs, spätestens im Warenkorb oder im ersten Schritt, im Seitentext klar angeben, ob Lieferbeschränkungen bestehen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "At the start of the order process, at the latest in the cart or the first step, state in the page text whether delivery restrictions exist. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Der Warenkorb oder der erste Schritt des Bestellvorgangs nennt im sichtbaren Text Liefergebiete oder Lieferbeschränkungen.",
            en: "The cart or the first step of the order process names delivery areas or delivery restrictions in its visible text.",
        },
    },
    group: "shop",
    id: "shop-checkout-delivery-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Am Anfang des gelesenen Bestellvorgangs, ab `{url}`, wurde keine Angabe zu Lieferbeschränkungen oder Liefergebieten gefunden.",
            recommendation: "Spätestens zu Beginn des Bestellvorgangs klar und deutlich angeben, ob Lieferbeschränkungen bestehen.",
            title: "Zu Beginn des Bestellvorgangs sind keine Lieferbeschränkungen genannt",
        },
        en: {
            observation: "At the start of the order process read, from `{url}`, no statement about delivery restrictions or delivery areas was found.",
            recommendation: "At the latest at the start of the order process, state clearly whether delivery restrictions exist.",
            title: "No delivery restrictions are named at the start of the order process",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.order,
};

export default checkoutDeliveryMissing;
