import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { blockedDestinations, INTEGRITY_BASIS } from "@/lib/site-check/rules/technical/integrity-policy";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A positive observation: the start page sends `Integrity-Policy` and its `blocked-destinations` list `script`. A policy
 * without `script` (only `style`, or an unreadable list) stays silent, and so does `Integrity-Policy-Report-Only` alone.
 */

const integrityPolicyOk: RuleDefinition<HttpScan> = {
    basis: INTEGRITY_BASIS,
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const destinations = blockedDestinations(start.headers["integrity-policy"] ?? "");

            return destinations.includes("script")
                ? [{ severity: "ok", state: "ok", values: { destinations: truncateQuote(destinations.join(", ")), url: start.finalUrl } }]
                : [];
        }).filter((result) => result.state !== "not-tested"),
    group: "technical",
    id: "technical-integrity-policy-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` sendet `Integrity-Policy`. Als `blocked-destinations` stehen darin {destinations}. Der Header wirkt nur, wenn Skripte und Stile von anderen Hosts ein `integrity`-Attribut tragen. Gelesen wurde nur der Header der Startseite. Ob alle Skripte ein solches Attribut haben, wurde nicht geprüft.",
            recommendation: "Nichts zu tun.",
            title: "Integrity-Policy gilt für Skripte",
        },
        en: {
            observation:
                "The start page `{url}` sends `Integrity-Policy`. Its `blocked-destinations` are {destinations}. The header only works when scripts and styles from other hosts carry an `integrity` attribute. Only the header of the start page was read. Whether every script has such an attribute was not checked.",
            recommendation: "Nothing to do.",
            title: "Integrity-Policy covers scripts",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default integrityPolicyOk;
