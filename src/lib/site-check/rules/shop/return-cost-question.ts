import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, egbgb, question, STEP, unreadReason, withdrawalSources } from "@/lib/site-check/rules/shop/shared";
import { RETURN_COSTS } from "@/lib/site-check/shop/patterns";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH03. BGB § 357 Abs. 5: the consumer bears the return costs only if the trader informed about this beforehand
 * (EGBGB Art. 246a § 1 Abs. 2 Satz 1 Nr. 2). Whether the shop wants the customer to bear them is the owner's choice, so
 * a missing statement is a question, not a finding.
 */

const returnCostQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("357", "§ 357 Abs. 5"), egbgb("Abs. 2 Satz 1 Nr. 2")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["physicalGoods", "no"]] });

        if (stopped) {
            return stopped;
        }

        const { unreadUrl, views } = withdrawalSources(input.http);

        if (unreadUrl !== undefined) {
            return [{ state: "not-tested", values: { reason: unreadReason(input.http, unreadUrl) } }];
        }

        return views.length === 0 || views.some((view) => RETURN_COSTS.test(view.folded)) ? [] : [question({ url: views[0]?.page.finalUrl ?? "" })];
    },
    fix: {
        change: {
            de: "Soll der Kunde die Kosten der Rücksendung tragen, in der Widerrufsinformation vorher darauf hinweisen. Ob der Kunde sie tragen soll, entscheidet der Betreiber. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "If the customer is to bear the return costs, say so beforehand in the withdrawal information. Whether the customer bears them is the owner's decision. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Widerrufsinformation sagt, wer die Kosten der Rücksendung trägt, oder der Betreiber hat bewusst darauf verzichtet.",
            en: "The text of the withdrawal information says who bears the cost of returning goods, or the owner has left it out on purpose.",
        },
    },
    group: "shop",
    id: "shop-return-cost-question",
    kind: "owner-question",
    messages: {
        de: {
            observation: "Im Text der Widerrufsinformation auf `{url}` wurde keine Angabe dazu gefunden, wer die Kosten der Rücksendung trägt.",
            recommendation:
                "Soll der Kunde die Kosten der Rücksendung tragen, muss die Widerrufsinformation das vorher sagen. Wer die Kosten tragen soll, entscheidet der Betreiber. Wurde das bewusst offen gelassen?",
            title: "Offene Frage zu den Kosten der Rücksendung",
        },
        en: {
            observation: "The text of the withdrawal information at `{url}` has no statement about who bears the cost of returning goods.",
            recommendation:
                "If the customer is to bear the return costs, the withdrawal information has to say so beforehand. Who bears them is the owner's decision. Was it left open on purpose?",
            title: "Open question about the cost of returns",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.withdrawalInformation,
};

export default returnCostQuestion;
