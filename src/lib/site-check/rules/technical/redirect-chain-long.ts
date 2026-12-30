import type { HttpScan } from "@/lib/site-check/http-types";
import { hopsOf, LONG_CHAIN, redirectPages, withUnfinishedProbes } from "@/lib/site-check/rules/technical/redirects";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * T03, second part: reaching a page takes two redirects, for example HTTP to HTTPS to the www host. Longer chains are
 * reported by `technical-redirect-chain-three-hops`, so one chain is never reported twice.
 */

const redirectChainLong: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "convention", reference: "Redirects customarily take one step", referenceDe: "Eine Weiterleitung braucht üblicherweise nur einen Schritt" },
    ],
    evaluate: (scan) =>
        withUnfinishedProbes(
            scan,
            redirectPages(scan)
                .filter((page) => hopsOf(page) > 1 && hopsOf(page) < LONG_CHAIN)
                .map((page): RuleResult => {
                    return { state: "found", values: { hops: hopsOf(page), url: page.url } };
                }),
        ),
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting die Weiterleitungen so einrichten, dass jede Adresse in einem Schritt zur endgültigen Adresse führt, statt über Zwischenstationen.",
            en: "On the web server or at the host, set up the redirects so every address leads to the final address in one step instead of through intermediate stops.",
        },
        location: "server",
        verify: {
            de: "Eine Anfrage an die genannte Adresse (etwa mit `curl -IL`) zeigt genau eine Weiterleitung, danach Status 200.",
            en: "A request to the address (for example with `curl -IL`) shows exactly one redirect, then status 200.",
        },
    },
    group: "technical",
    id: "technical-redirect-chain-long",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` führt über {hops} Weiterleitungen zur Seite.",
            recommendation: "Die Weiterleitungen so einrichten, dass jede Adresse in einem Schritt zur endgültigen Adresse führt.",
            title: "Eine Adresse leitet mehrfach weiter",
        },
        en: {
            observation: "`{url}` takes {hops} redirects to reach the page.",
            recommendation: "Set up the redirects so that every address leads to the final address in one step.",
            title: "An address redirects more than once",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default redirectChainLong;
