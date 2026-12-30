import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { hstsOf, PRELOAD_BASIS, unmetRequirements } from "@/lib/site-check/rules/technical/hsts-header";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The start page sends `preload` in `Strict-Transport-Security`, but the header does not meet the header requirements of
 * the preload list. A header with `preload` is a request for inclusion, and leaving the list is slow. The rule reads the
 * header only: no request to the list, so it does not know whether the domain is on it. A page without the header says
 * nothing here (`hsts-present` covers that).
 */

const hstsPreload: RuleDefinition<HttpScan> = {
    basis: PRELOAD_BASIS,
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const read = hstsOf(start);
            const missing = read?.header.preload === true ? unmetRequirements(read.header) : [];

            return read !== undefined && missing.length > 0
                ? [{ state: "found", values: { missing: missing.join(", "), url: start.finalUrl, value: truncateQuote(read.value) } }]
                : [];
        }),
    fix: {
        change: {
            de: "Im Header `Strict-Transport-Security` der Startseite `includeSubDomains` und ein `max-age` von mindestens 31536000 Sekunden ergänzen, oder `preload` weglassen, solange nicht feststeht, dass alle Subdomains dauerhaft über HTTPS erreichbar sind.",
            en: "In the `Strict-Transport-Security` header of the start page, add `includeSubDomains` and a `max-age` of at least 31536000 seconds, or leave out `preload` until it is certain that every subdomain stays reachable over HTTPS.",
        },
        examples: [{ code: "Strict-Transport-Security: max-age=31536000; includeSubDomains; preload", language: "http" }],
        location: "server",
        verify: {
            de: "Die Antwort der Startseite enthält `Strict-Transport-Security` mit `max-age` von mindestens 31536000 und `includeSubDomains`, oder ohne `preload`.",
            en: "The start page response carries `Strict-Transport-Security` with a `max-age` of at least 31536000 and `includeSubDomains`, or without `preload`.",
        },
    },
    group: "technical",
    id: "technical-hsts-preload",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` sendet `Strict-Transport-Security` mit `preload` und dem Wert `{value}`. Die Preload-Liste der Browser verlangt für den Header ein `max-age` von mindestens 31536000 Sekunden, `includeSubDomains` und `preload`. Es fehlt oder genügt nicht: {missing}. Gelesen wurde nur der Header. Ob die Domain in der Liste steht, wurde nicht abgefragt.",
            recommendation:
                "`includeSubDomains` und ein `max-age` von mindestens 31536000 Sekunden ergänzen, oder `preload` weglassen, solange nicht feststeht, dass alle Subdomains dauerhaft über HTTPS erreichbar sind. Ein Austritt aus der Liste gilt als langsam und mühsam.",
            title: "HSTS bittet um Aufnahme in die Preload-Liste, erfüllt aber deren Anforderungen nicht",
        },
        en: {
            observation:
                "The start page `{url}` sends `Strict-Transport-Security` with `preload` and the value `{value}`. The browsers' preload list asks for a `max-age` of at least 31536000 seconds, `includeSubDomains` and `preload` in the header. Missing or not enough is {missing}. Only the header was read. Whether the domain is on the list was not looked up.",
            recommendation:
                "Add `includeSubDomains` and a `max-age` of at least 31536000 seconds, or leave `preload` out until it is certain that every subdomain stays reachable over HTTPS. Leaving the list is slow and painful.",
            title: "HSTS asks for the preload list but does not meet its requirements",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default hstsPreload;
