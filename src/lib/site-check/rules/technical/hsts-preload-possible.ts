import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { hstsOf, PRELOAD_BASIS, unmetRequirements } from "@/lib/site-check/rules/technical/hsts-header";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The header meets the header requirements of the preload list but has no `preload`. Applying is an owner decision
 * because leaving the list is slow. An unreachable start page is reported by `technical-hsts-preload`, not again here.
 */

const hstsPreloadPossible: RuleDefinition<HttpScan> = {
    basis: PRELOAD_BASIS,
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const read = hstsOf(start);

            return read !== undefined && !read.header.preload && unmetRequirements(read.header).length === 0
                ? [{ state: "found", values: { url: start.finalUrl, value: truncateQuote(read.value) } }]
                : [];
        }).filter((result) => result.state !== "not-tested"),
    fix: {
        change: {
            de: "Die Betreiber entscheiden, ob die Domain in die Preload-Liste soll. Wer aufnehmen lassen will, prüft zuerst, dass alle Subdomains dauerhaft über HTTPS erreichbar sind, und ergänzt dann `preload` im Header `Strict-Transport-Security`. Wer nicht aufnehmen lassen will, muss nichts ändern.",
            en: "The owners decide whether the domain should join the preload list. Anyone who wants to join first checks that every subdomain stays reachable over HTTPS and then adds `preload` to the `Strict-Transport-Security` header. Owners who do not want to join need to change nothing.",
        },
        examples: [{ code: "Strict-Transport-Security: max-age=31536000; includeSubDomains; preload", language: "http" }],
        location: "process",
        verify: {
            de: "Die Antwort der Startseite enthält `Strict-Transport-Security` mit `preload`, falls die Aufnahme gewollt ist.",
            en: "The start page response carries `Strict-Transport-Security` with `preload` if joining is wanted.",
        },
    },
    group: "technical",
    id: "technical-hsts-preload-possible",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` sendet `Strict-Transport-Security` mit dem Wert `{value}`. Der Header erfüllt die Anforderungen der Preload-Liste der Browser an den Header, denn `max-age` beträgt mindestens 31536000 Sekunden und `includeSubDomains` ist gesetzt. Nur `preload` fehlt. Gelesen wurde nur der Header, nicht Zertifikat, Weiterleitung oder Subdomains. Ob die Domain schon in der Liste steht, wurde nicht abgefragt.",
            recommendation:
                "Ob die Domain in die Liste soll, entscheiden die Betreiber. Die Aufnahme lässt sich nur langsam rückgängig machen. Vor dem Ergänzen von `preload` prüfen, dass alle Subdomains dauerhaft über HTTPS erreichbar sind. Wer nicht aufnehmen lassen will, muss nichts tun.",
            title: "Der HSTS-Header könnte für die Preload-Liste reichen",
        },
        en: {
            observation:
                "The start page `{url}` sends `Strict-Transport-Security` with the value `{value}`. The header meets the header requirements of the browsers' preload list, because `max-age` is at least 31536000 seconds and `includeSubDomains` is set. Only `preload` is missing. Only the header was read, not the certificate, the redirect or the subdomains. Whether the domain is already on the list was not looked up.",
            recommendation:
                "Whether the domain should join the list is the owners' decision. Leaving the list again is slow. Before adding `preload`, check that every subdomain stays reachable over HTTPS. Owners who do not want to join need to do nothing.",
            title: "The HSTS header may be enough for the preload list",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default hstsPreloadPossible;
