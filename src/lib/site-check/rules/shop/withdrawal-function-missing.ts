import { findLegalPages } from "@/lib/site-check/legal/pages";
import { withdrawalControls, loginScope, scopeValues } from "@/lib/site-check/rules/shop/controls";
import { gate } from "@/lib/site-check/rules/shop/gate";
import { absent, bgb, STEP } from "@/lib/site-check/rules/shop/shared";
import { parsedBody } from "@/lib/site-check/scan/html";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Plan 006, SH04. BGB § 356a Abs. 1 (in force since 19 June 2026): a withdrawal function labelled "Vertrag widerrufen" or
 * an equivalent. Read: the labels of links and buttons, not running text. A link to the withdrawal information is not the
 * function. The function may sit behind a login, which the scan does not reach; the text says so.
 */

const DESCRIBED = /widerrufsfunktion|(?:schaltfläche|button|link)[^.]{0,40}vertrag widerrufen/iu;

const withdrawalFunctionMissing: RuleDefinition<ShopScan> = {
    basis: [bgb("356a", "§ 356a Abs. 1")],
    evaluate: (input) => {
        const stopped = gate(input, { skipWhen: [["concludesOnline", "no"]] });

        if (stopped) {
            return stopped;
        }

        if (withdrawalControls(input).some((control) => control.match !== "info")) {
            return [];
        }

        // The terms or the policy of the shop describe the function: a script may add the button, which the source does not show.
        if (findLegalPages(input.http).some(({ page }) => page !== undefined && DESCRIBED.test(parsedBody(page).text))) {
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
            de: "Für Verträge, die über die Website geschlossen werden, im HTML eine Widerrufsfunktion mit der Beschriftung „Vertrag widerrufen“ bereitstellen, gut sichtbar und während der Widerrufsfrist ständig erreichbar. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "For contracts concluded on the website, provide in the HTML a withdrawal function labelled “Vertrag widerrufen”, clearly visible and permanently reachable during the withdrawal period. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [{ code: '<a href="/widerruf">Vertrag widerrufen</a>', language: "html" }],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Auf den Seiten des Shops führt ein Link oder eine Schaltfläche „Vertrag widerrufen“ zum Widerruf, nicht nur ein Link zur Widerrufsbelehrung.",
            en: "On the pages of the shop, a link or button “Vertrag widerrufen” leads to the withdrawal, not only a link to the withdrawal information.",
        },
    },
    group: "shop",
    id: "shop-withdrawal-function-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf den {count} gelesenen Seiten gibt es keinen Link und keine Schaltfläche, die zum Widerruf führt, abgesehen von Links zur Widerrufsbelehrung. {scopeDe}",
            recommendation:
                "Bei Verträgen, die über die Website geschlossen werden, eine Widerrufsfunktion mit der Beschriftung „Vertrag widerrufen“ bereitstellen, gut sichtbar und während der Widerrufsfrist ständig erreichbar.",
            title: "Keine Widerrufsfunktion auf den gelesenen Seiten gefunden",
        },
        en: {
            observation:
                "On the {count} pages read, there is no link and no button that leads to withdrawal, apart from links to the withdrawal information. {scopeEn}",
            recommendation:
                "For contracts concluded on the website, provide a withdrawal function labelled “Vertrag widerrufen”, clearly visible and permanently reachable during the withdrawal period.",
            title: "No withdrawal function found on the pages read",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.withdrawalFunction,
};

export default withdrawalFunctionMissing;
