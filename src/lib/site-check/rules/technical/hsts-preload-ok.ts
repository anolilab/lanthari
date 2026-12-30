import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { hstsOf, PRELOAD_BASIS, unmetRequirements } from "@/lib/site-check/rules/technical/hsts-header";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the header has `preload` and meets the header requirements of the preload list. It says nothing about the other requirements or about the list itself. */

const hstsPreloadOk: RuleDefinition<HttpScan> = {
    basis: PRELOAD_BASIS,
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const read = hstsOf(start);

            return read !== undefined && read.header.preload && unmetRequirements(read.header).length === 0
                ? [{ severity: "ok", state: "ok", values: { url: start.finalUrl, value: truncateQuote(read.value) } }]
                : [];
        }).filter((result) => result.state !== "not-tested"),
    group: "technical",
    id: "technical-hsts-preload-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` sendet `Strict-Transport-Security` mit dem Wert `{value}`. Der Header enthält `preload` und erfüllt die Anforderungen der Preload-Liste der Browser an den Header. Gelesen wurde nur der Header, nicht Zertifikat, Weiterleitung oder Subdomains. Ob die Domain in der Liste steht, wurde nicht abgefragt.",
            recommendation: "Nichts zu tun.",
            title: "Der HSTS-Header erfüllt die Header-Anforderungen der Preload-Liste",
        },
        en: {
            observation:
                "The start page `{url}` sends `Strict-Transport-Security` with the value `{value}`. The header contains `preload` and meets the header requirements of the browsers' preload list. Only the header was read, not the certificate, the redirect or the subdomains. Whether the domain is on the list was not looked up.",
            recommendation: "Nothing to do.",
            title: "The HSTS header meets the preload list's header requirements",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default hstsPreloadOk;
