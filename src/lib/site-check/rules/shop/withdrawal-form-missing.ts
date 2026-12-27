import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, egbgb, egbgbAnlage, STEP, unreadReason, withdrawalSources } from "@/lib/site-check/rules/shop/shared";
import { MODEL_FORM } from "@/lib/site-check/shop/patterns";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH02 (model form). EGBGB Art. 246a § 1 Abs. 2 Satz 1 Nr. 1 names the model withdrawal form of Anlage 2; its
 * text opens with "Hiermit widerrufe(n) ich/wir". A form offered only as a file without link text cannot be seen here.
 */

const withdrawalFormMissing: RuleDefinition<ShopScan> = {
    basis: [egbgb("Abs. 2 Satz 1 Nr. 1"), egbgbAnlage("Anlage 2")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        const { unreadUrl, views } = withdrawalSources(input.http);

        if (unreadUrl !== undefined) {
            return [{ state: "not-tested", values: { reason: unreadReason(input.http, unreadUrl) } }];
        }

        if (views.length === 0 || views.some((view) => MODEL_FORM.test(view.folded))) {
            return [];
        }

        return absent(shopSiteOf(input.http), { url: views[0]?.page.finalUrl ?? "" });
    },
    fix: {
        change: {
            de: "Das Muster-Widerrufsformular aus Anlage 2 zum EGBGB in die Widerrufsinformation aufnehmen oder darauf verlinken. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Include the model withdrawal form from Anlage 2 to the EGBGB in the withdrawal information, or link to it. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Seite mit der Widerrufsinformation enthält das Muster-Widerrufsformular im Text oder einen Link darauf.",
            en: "The page with the withdrawal information contains the model withdrawal form in its text or a link to it.",
        },
    },
    group: "shop",
    id: "shop-withdrawal-form-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Im Text der Widerrufsinformation auf `{url}` wurde weder der Name des Muster-Widerrufsformulars noch dessen Einleitung „Hiermit widerrufe(n) ich/wir“ gefunden.",
            recommendation: "Das Muster-Widerrufsformular aus Anlage 2 zum EGBGB in die Widerrufsinformation aufnehmen oder darauf verlinken.",
            title: "Kein Muster-Widerrufsformular im Text der Widerrufsinformation gefunden",
        },
        en: {
            observation:
                "The text of the withdrawal information at `{url}` contains neither the name of the model withdrawal form nor its opening “Hiermit widerrufe(n) ich/wir”.",
            recommendation: "Include the model withdrawal form from Anlage 2 to the EGBGB in the withdrawal information, or link to it.",
            title: "No model withdrawal form found in the withdrawal information",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.withdrawalInformation,
};

export default withdrawalFormMissing;
