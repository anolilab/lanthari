import type { HttpScan } from "@/lib/site-check/http-types";
import { withUnfinishedProbes } from "@/lib/site-check/rules/technical/redirects";
import { pagesWithRole } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/** T03, first part: the address without HTTPS answers with content and does not redirect to the HTTPS address. */

const httpNotRedirected: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "A site served over HTTPS redirects its plain HTTP address",
            referenceDe: "Eine Website mit HTTPS leitet ihre Adresse ohne HTTPS weiter",
        },
    ],
    evaluate: (scan) => {
        const found = pagesWithRole(scan, "probe")
            .filter((page) => page.url.startsWith("http:") && page.finalUrl.startsWith("http:") && page.status < 400)
            .map((page): RuleResult => {
                return { state: "found", values: { status: page.status, url: page.url } };
            });

        return withUnfinishedProbes(scan, found, "http:");
    },
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting alle Anfragen über HTTP dauerhaft mit 301 auf die HTTPS-Adresse derselben Seite umleiten.",
            en: "On the web server or at the host, redirect all plain HTTP requests permanently with 301 to the HTTPS address of the same page.",
        },
        examples: [{ code: "HTTP/1.1 301 Moved Permanently\nLocation: https://example.com/", language: "http" }],
        location: "server",
        verify: {
            de: "Eine Anfrage an die Adresse ohne HTTPS (etwa mit `curl -I`) liefert 301 mit einem `Location`-Header auf die `https:`-Adresse.",
            en: "A request to the plain HTTP address (for example with `curl -I`) returns 301 with a `Location` header pointing to the `https:` address.",
        },
    },
    group: "technical",
    id: "technical-http-not-redirected",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` antwortet mit Status {status} und leitet nicht auf die HTTPS-Adresse weiter.",
            recommendation: "Am Webserver oder beim Hosting alle Anfragen über HTTP dauerhaft (301) auf HTTPS umleiten.",
            title: "Die Adresse ohne HTTPS leitet nicht weiter",
        },
        en: {
            observation: "`{url}` answers with status {status} and does not redirect to the HTTPS address.",
            recommendation: "Redirect all plain HTTP requests permanently (301) to HTTPS on the web server or at the host.",
            title: "The address without HTTPS does not redirect",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default httpNotRedirected;
