import { truncateQuote } from "@/lib/site-check/message";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { bgb, question, STEP } from "@/lib/site-check/rules/shop/shared";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH06 (trigger). BGB § 312k Abs. 1: the cancellation button concerns contracts for a continuing obligation that
 * obliges the trader to a paid performance and that consumers can conclude on a website. A mention of a subscription or
 * a membership on the pages does not show that such a contract exists, so it is a question for an owner who has not
 * answered, and the rules about the cancellation button wait for the owner's yes. The example address is the first one in code-point order and stands in plain
 * text, so the finding's anchor is the rule's id whatever page a check read first.
 */

const subscriptionQuestion: RuleDefinition<ShopScan> = {
    basis: [bgb("312k", "§ 312k Abs. 1")],
    evaluate: (input) => {
        const stopped = gate(input);

        if (stopped) {
            return stopped;
        }

        // An answered question leaves nothing to ask.
        if (input.answers.subscription !== "unknown") {
            return [];
        }

        const { subscription } = shopSiteOf(input.http).detection;

        // The result is about the page it names, so a later check that did not read that page does not take the question for settled.
        return subscription === undefined ? [] : [{ ...question({ url: truncateQuote(subscription.url), word: subscription.word }), page: subscription.url }];
    },
    fix: {
        change: {
            de: "Der Betreiber klärt, ob Verbraucher über die Website Verträge mit laufender Zahlung abschließen können. Wenn ja, ist eine Schaltfläche „Verträge hier kündigen“ bereitzustellen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "The owner clarifies whether consumers can conclude contracts with continuing payment on the website. If so, a button “Verträge hier kündigen” has to be provided. A lawyer decides and approves it. A draft can be written before that.",
        },

        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Die Antwort ist festgehalten, und wo solche Verträge bestehen, führt auf jeder Seite ein Link oder eine Schaltfläche „Verträge hier kündigen“ zur Kündigung.",
            en: "The answer is recorded, and where such contracts exist, a link or button “Verträge hier kündigen” leads to the cancellation on every page.",
        },
    },
    group: "shop",
    id: "shop-subscription-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf {url} kommt das Wort „{word}“ vor. Ob damit ein Vertrag mit laufender Zahlung gemeint ist, der online abgeschlossen werden kann, lässt sich aus der Seite nicht ablesen.",
            recommendation:
                "Gibt es Verträge mit laufender Zahlung, die Verbraucher über die Website abschließen können, gehört dazu eine Schaltfläche „Verträge hier kündigen“. Gibt es solche Verträge?",
            title: "Offene Frage zu Abos und Mitgliedschaften",
        },
        en: {
            observation:
                "The word “{word}” appears at {url}. Whether it refers to a contract with continuing payment that can be concluded online cannot be read from the page.",
            recommendation:
                "If consumers can conclude contracts with continuing payment on the website, a button “Verträge hier kündigen” is part of it. Are there such contracts?",
            title: "Open question about subscriptions and memberships",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.cancellation,
};

export default subscriptionQuestion;
