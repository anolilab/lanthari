import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import { TERMS_TEXT } from "@/lib/site-check/shop/patterns";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, terms available. BGB § 312i is not limited to consumers; the research note lists retrievable terms among the
 * duties it owes "dem Kunden" and gives no paragraph for it. Whether the shop uses general terms at all is the owner's
 * choice, so a missing terms page is a question, not a finding. The rule therefore also runs when the owner sells to
 * businesses only.
 */

const termsQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("312i", "§ 312i")],
    evaluate: (input) => {
        const stopped = gate(input, { consumersOnly: false, skipWhen: [["concludesOnline", "no"]] });

        if (stopped) {
            return stopped;
        }

        const site = shopSiteOf(input.http);

        if (site.legal.has("terms") || site.views.some((view) => TERMS_TEXT.test(view.folded))) {
            return [];
        }

        return site.coverage.untested.length > 0
            ? [{ state: "not-tested", values: { reason: site.coverage.reason } }]
            : [question({ count: site.views.length })];
    },
    fix: {
        change: {
            de: "Der Betreiber entscheidet, ob der Shop Allgemeine Geschäftsbedingungen verwendet. Wenn ja, die Vertragsbestimmungen auf einer Seite bereitstellen und im Footer und im Bestellvorgang verlinken. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "The owner decides whether the shop uses general terms. If so, publish the contract terms on a page and link them in the footer and in the order process. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Der Footer oder der Bestellvorgang enthält einen Link zu den Allgemeinen Geschäftsbedingungen, oder der Betreiber hat entschieden, keine zu verwenden.",
            en: "The footer or the order process contains a link to the general terms, or the owner has decided not to use any.",
        },
    },
    group: "shop",
    id: "shop-terms-question",
    kind: "owner-question",
    messages: {
        de: {
            observation: "Auf den {count} gelesenen Seiten wurde weder ein Link zu Allgemeinen Geschäftsbedingungen noch ein Abschnitt dazu im Text gefunden.",
            recommendation:
                "Bei Verträgen, die über die Website zustande kommen, müssen die Vertragsbestimmungen bei Vertragsschluss abrufbar sein. Ob der Shop Allgemeine Geschäftsbedingungen verwendet, entscheidet der Betreiber. Gibt es welche?",
            title: "Offene Frage zu den Allgemeinen Geschäftsbedingungen",
        },
        en: {
            observation: "On the {count} pages read, neither a link to general terms nor a section about them in the text was found.",
            recommendation:
                "For contracts concluded through the website, the contract terms must be retrievable at conclusion. Whether the shop uses general terms is the owner's decision. Are there any?",
            title: "Open question about the general terms",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.information,
};

export default termsQuestion;
