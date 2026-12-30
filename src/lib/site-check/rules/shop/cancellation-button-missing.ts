import { cancellationControls, loginScope, scopeValues } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, bgb, STEP } from "@/lib/site-check/rules/shop/shared";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH06. BGB § 312k Abs. 2: for paid continuing contracts that consumers can conclude on a website, a button
 * "Verträge hier kündigen" or an equivalent, always available. The check runs when the owner confirms such a contract; a
 * mention on the pages only leads to `shop-subscription-question`. Labels of links and buttons on the pages, and of the
 * checkout snapshots when there are any.
 */

const cancellationButtonMissing: RuleDefinition<ShopScan> = {
    basis: [bgb("312k", "§ 312k Abs. 1 und 2")],
    evaluate: (input) => {
        const stopped = gate(input, { subscription: true });

        if (stopped) {
            return stopped;
        }

        if (cancellationControls(input).some((control) => control.match !== "info")) {
            return [];
        }

        // A login is stored but was not read this time: the function may sit behind it, so nothing is said, and what was found before stays.
        const scope = loginScope(input);

        if (scope.state === "unread") {
            return [{ state: "not-tested", values: { reason: scope.reason } }];
        }

        return absent(shopSiteOf(input.http), { count: shopSiteOf(input.http).views.length, ...scopeValues(scope) });
    },
    fix: {
        change: {
            de: "Auf der Website einen Link oder eine Schaltfläche „Verträge hier kündigen“ bereitstellen, ständig verfügbar und leicht zugänglich, etwa im Footer jeder Seite. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the website, provide a link or button “Verträge hier kündigen”, permanently available and easy to reach, for example in the footer of every page. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: '<a href="/kuendigen">Verträge hier kündigen</a>', language: "html" }],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Seite des Shops führt ein Link oder eine Schaltfläche „Verträge hier kündigen“ zur Kündigung.",
            en: "On every page of the shop, a link or button “Verträge hier kündigen” leads to the cancellation.",
        },
    },
    group: "shop",
    id: "shop-cancellation-button-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf den {count} gelesenen Seiten gibt es keinen Link und keine Schaltfläche zum Kündigen von Verträgen, obwohl der Betreiber angibt, dass sich Abos oder Mitgliedschaften online abschließen lassen. {scopeDe}",
            recommendation:
                "Bei einem entgeltlichen Dauerschuldverhältnis, das über die Website abgeschlossen werden kann, eine Schaltfläche „Verträge hier kündigen“ bereitstellen, ständig verfügbar und leicht zugänglich.",
            title: "Keine Kündigungsschaltfläche auf den gelesenen Seiten gefunden",
        },
        en: {
            observation:
                "On the {count} pages read, there is no link and no button for cancelling contracts, although the owner says that subscriptions or memberships can be concluded online. {scopeEn}",
            recommendation:
                "For a paid continuing contract that can be concluded on the website, provide a button “Verträge hier kündigen”, permanently available and easy to reach.",
            title: "No cancellation button found on the pages read",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.cancellation,
};

export default cancellationButtonMissing;
