import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, bgb, egbgb, egbgbAnlage, STEP, withdrawalSources } from "@/lib/site-check/rules/shop/shared";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH01. The withdrawal information (EGBGB Art. 246a § 1 Abs. 2, Anlage 1) is a page or a section that a link
 * leads to. Found here: a link of the withdrawal kind, or running text about the right of withdrawal on a page read.
 */

const withdrawalPageMissing: RuleDefinition<ShopScan> = {
    basis: [egbgb("Abs. 2 Satz 1 Nr. 1"), egbgbAnlage("Anlage 1"), bgb("356", "§ 356 Abs. 3")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        return site.legal.has("withdrawal") || withdrawalSources(input.http).views.length > 0 ? [] : absent(site, { count: site.views.length });
    },
    fix: {
        change: {
            de: "Die Widerrufsbelehrung für Verbraucher als Seite oder Abschnitt bereitstellen und aus dem Footer und aus dem Bestellvorgang verlinken. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Provide the withdrawal information for consumers as a page or section and link it from the footer and from the order process. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Footer und der Bestellvorgang enthalten einen Link, der zur Widerrufsbelehrung führt.",
            en: "The footer and the order process contain a link that leads to the withdrawal information.",
        },
    },
    group: "shop",
    id: "shop-withdrawal-page-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Auf den {count} gelesenen Seiten wurde weder ein Link zu einer Widerrufsbelehrung noch ein Abschnitt dazu im Text gefunden.",
            recommendation:
                "Die Widerrufsbelehrung für Verbraucher bereitstellen, aus dem Footer und aus dem Bestellvorgang erreichbar. Ob sie vollständig ist, bleibt eine rechtliche Prüfung.",
            title: "Keine Widerrufsbelehrung auf den gelesenen Seiten gefunden",
        },
        en: {
            observation: "On the {count} pages read, neither a link to withdrawal information nor a section about it in the text was found.",
            recommendation:
                "Provide the withdrawal information for consumers, reachable from the footer and from the order process. Whether it is complete remains a legal review.",
            title: "No withdrawal information found on the pages read",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.withdrawalInformation,
};

export default withdrawalPageMissing;
