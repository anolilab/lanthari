import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { chainUrls, hopsOf, LONG_CHAIN, redirectPages, withUnfinishedProbes } from "@/lib/site-check/rules/technical/redirects";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/** T03, third part: the way from a requested address to its final page takes three or more redirects. A convention, not a requirement. */

const redirectChainThreeHops: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Redirect chains customarily take one or two steps, no source states a limit",
            referenceDe: "Weiterleitungsketten haben üblicherweise einen oder zwei Schritte, keine Quelle nennt eine Grenze",
        },
    ],
    evaluate: (scan) =>
        withUnfinishedProbes(
            scan,
            redirectPages(scan)
                .filter((page) => hopsOf(page) >= LONG_CHAIN)
                .map((page): RuleResult => {
                    return { state: "found", values: { chain: truncateQuote(chainUrls(page).join(" → ")), hops: hopsOf(page), url: page.url } };
                }),
        ),
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting die Weiterleitungen so einrichten, dass jede Adresse in einem Schritt zur endgültigen Adresse führt. Dazu das Ziel jeder Regel auf die endgültige Adresse zeigen lassen, nicht auf die nächste Zwischenstation.",
            en: "On the web server or at the host, set up the redirects so every address leads to the final address in one step. To do so, point the target of each rule at the final address, not at the next intermediate stop.",
        },
        location: "server",
        verify: {
            de: "Eine Anfrage an die genannte Adresse (etwa mit `curl -IL`) zeigt genau eine Weiterleitung, danach Status 200.",
            en: "A request to the address (for example with `curl -IL`) shows exactly one redirect, then status 200.",
        },
    },
    group: "technical",
    id: "technical-redirect-chain-three-hops",
    kind: "measured",
    messages: {
        de: {
            observation:
                "`{url}` führt über {hops} Weiterleitungen zur Seite, nämlich über `{chain}`. Als Konvention gelten ein oder zwei Schritte als üblich.",
            recommendation:
                "Die Weiterleitungen so einrichten, dass jede Adresse in einem Schritt zur endgültigen Adresse führt. Jeder zusätzliche Schritt kostet eine Anfrage und Ladezeit.",
            title: "Eine Adresse leitet dreimal oder öfter weiter",
        },
        en: {
            observation: "`{url}` takes {hops} redirects to reach the page, namely through `{chain}`. One or two steps are customary by convention.",
            recommendation:
                "Set up the redirects so that every address leads to the final address in one step. Every extra step costs a request and load time.",
            title: "An address redirects three times or more",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default redirectChainThreeHops;
