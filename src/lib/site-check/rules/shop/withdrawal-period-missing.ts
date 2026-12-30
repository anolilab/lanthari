import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, bgb, egbgbAnlage, STEP, unreadReason, withdrawalSources } from "@/lib/site-check/rules/shop/shared";
import { WITHDRAWAL_PERIOD } from "@/lib/site-check/shop/patterns";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH02 (period). BGB § 355 Abs. 2: the withdrawal period is 14 days; Anlage 1 opens with the sentence about
 * "vierzehn Tagen". Searched: the text of the withdrawal page, the terms page and a page with the information in running text.
 */

const withdrawalPeriodMissing: RuleDefinition<ShopScan> = {
    basis: [bgb("355", "§ 355 Abs. 2"), egbgbAnlage("Anlage 1")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        const { unreadUrl, views } = withdrawalSources(input.http);

        if (unreadUrl !== undefined) {
            return [{ state: "not-tested", values: { reason: unreadReason(input.http, unreadUrl) } }];
        }

        // No withdrawal information at all is the finding of `shop-withdrawal-page-missing`, not of this rule.
        if (views.length === 0 || views.some((view) => WITHDRAWAL_PERIOD.test(view.folded))) {
            return [];
        }

        return absent(shopSiteOf(input.http), { url: views[0]?.page.finalUrl ?? "" });
    },
    fix: {
        change: {
            de: "Die Frist von 14 Tagen in der Widerrufsbelehrung nennen, am besten mit dem Mustertext der Anlage 1 zum EGBGB. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "State the 14-day period in the withdrawal information, best with the model text of Anlage 1 to the EGBGB. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Widerrufsinformation nennt „14 Tage“ oder „vierzehn Tage“.",
            en: "The text of the withdrawal information states “14 days” or “fourteen days”.",
        },
    },
    group: "shop",
    id: "shop-withdrawal-period-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Im Text der Widerrufsinformation auf `{url}` wurde weder „14 Tage“ noch „vierzehn Tage“ gefunden.",
            recommendation: "Die Frist von 14 Tagen in der Widerrufsbelehrung nennen, am besten mit dem Mustertext der Anlage 1 zum EGBGB.",
            title: "Die Widerrufsfrist wird im Text der Widerrufsinformation nicht genannt",
        },
        en: {
            observation: "The text of the withdrawal information at `{url}` contains neither “14 days” nor “fourteen days”.",
            recommendation: "State the 14-day period in the withdrawal information, best with the model text of Anlage 1 to the EGBGB.",
            title: "The withdrawal period is not stated in the withdrawal information",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.withdrawalInformation,
};

export default withdrawalPeriodMissing;
