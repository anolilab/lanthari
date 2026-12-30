import type { HttpScan } from "@/lib/site-check/http-types";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The three optional cross-origin isolation headers: Cross-Origin-Opener-Policy, Cross-Origin-Embedder-Policy and
 * Cross-Origin-Resource-Policy. Not required for a site to work and not a legal defect; a low hardening hint.
 */

const ISOLATION_HEADERS = ["Cross-Origin-Opener-Policy", "Cross-Origin-Embedder-Policy", "Cross-Origin-Resource-Policy"];

const isolationHeadersMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "MDN, Cross-Origin-Opener-Policy",
            referenceDe: "MDN, Cross-Origin-Opener-Policy",
            url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Opener-Policy",
        },
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "MDN, Cross-Origin-Embedder-Policy",
            referenceDe: "MDN, Cross-Origin-Embedder-Policy",
            url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy",
        },
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "MDN, Cross-Origin-Resource-Policy",
            referenceDe: "MDN, Cross-Origin-Resource-Policy",
            url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Resource-Policy",
        },
    ],
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const missing = ISOLATION_HEADERS.filter((name) => (start.headers[name.toLowerCase()] ?? "").trim() === "");

            if (missing.length === 0) {
                return [];
            }

            return [{ page: start.finalUrl, state: "found", values: { count: missing.length, missing: missing.join(", "), url: start.finalUrl } }];
        }),
    fix: {
        change: {
            de: "Am Webserver `Cross-Origin-Opener-Policy: same-origin` und `Cross-Origin-Resource-Policy: same-origin` setzen. `Cross-Origin-Embedder-Policy: require-corp` nur setzen, wenn alle eingebundenen fremden Ressourcen CORP oder CORS erlauben, sonst lädt die Seite sie nicht mehr.",
            en: "Set `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin` on the web server. Set `Cross-Origin-Embedder-Policy: require-corp` only when all embedded third-party resources allow CORP or CORS, otherwise the page stops loading them.",
        },
        examples: [
            {
                code: "Cross-Origin-Opener-Policy: same-origin\nCross-Origin-Resource-Policy: same-origin",
                language: "http",
            },
        ],
        location: "server",
        verify: {
            de: "Die Antwort der Startseite enthält die gewünschten Isolations-Header und lädt alle eingebundenen Ressourcen weiterhin fehlerfrei.",
            en: "The start page response carries the desired isolation headers and still loads all embedded resources without error.",
        },
    },
    group: "technical",
    id: "technical-isolation-headers-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Startseite `{url}` sendet {count} der drei optionalen Isolations-Header nicht: {missing}.",
            recommendation:
                "Die Header setzen, wo sie die eingebundenen Ressourcen nicht blockieren. Die Header sind optional und kein Pflichtbestandteil einer sicheren Website.",
            title: "Optionale Header zur Isolation zwischen Ursprüngen fehlen",
        },
        en: {
            observation: "The start page `{url}` does not send {count} of the three optional isolation headers: {missing}.",
            recommendation: "Set the headers where they do not block embedded resources. They are optional and not a required part of a secure website.",
            title: "Optional cross-origin isolation headers are missing",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-hardening",
};

export default isolationHeadersMissing;
