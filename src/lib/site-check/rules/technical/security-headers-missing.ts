import type { HttpScan } from "@/lib/site-check/http-types";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * T01: security headers the start page does not send. A header that is present is not judged for its value here, except
 * that `X-Frame-Options` counts as covered by a `frame-ancestors` directive in the Content-Security-Policy.
 */

const CHECKED_HEADERS = [
    "Strict-Transport-Security",
    "Content-Security-Policy",
    "X-Frame-Options",
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
];

const securityHeadersMissing: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "guidance", reference: "Vendor documentation on HTTP security headers", referenceDe: "Herstellerdokumentation zu HTTP-Sicherheits-Headern" },
    ],
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const isSecure = start.finalUrl.startsWith("https:");
            const hasFrameAncestors = (start.headers["content-security-policy"] ?? "").toLowerCase().includes("frame-ancestors");
            const missing = CHECKED_HEADERS.filter((name) => {
                const value = (start.headers[name.toLowerCase()] ?? "").trim();

                if (name === "X-Frame-Options" && hasFrameAncestors) {
                    return false;
                }

                return value === "" || (name === "Strict-Transport-Security" && !isSecure);
            });

            return missing.length > 0 ? [{ state: "found", values: { count: missing.length, missing: missing.join(", "), url: start.finalUrl } }] : [];
        }),
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting die fehlenden Sicherheits-Header in den Antworten der Seite setzen. Eine `Content-Security-Policy` zuerst testen, etwa als `Content-Security-Policy-Report-Only`, weil sie Skripte und Bilder blockieren kann, die die Seite benötigt.",
            en: "On the web server or at the host, set the missing security headers in the page's responses. Test a `Content-Security-Policy` first, for example as `Content-Security-Policy-Report-Only`, because it can block scripts and images the page needs.",
        },
        examples: [
            {
                code: "Strict-Transport-Security: max-age=31536000; includeSubDomains\nX-Content-Type-Options: nosniff\nX-Frame-Options: SAMEORIGIN\nReferrer-Policy: strict-origin-when-cross-origin\nPermissions-Policy: camera=(), microphone=(), geolocation=()",
                language: "http",
            },
        ],
        location: "server",
        verify: {
            de: "Die Antwort der Startseite enthält alle sechs Header, `X-Frame-Options` darf durch `frame-ancestors` in der `Content-Security-Policy` ersetzt sein.",
            en: "The start page response carries all six headers, and `X-Frame-Options` may be replaced by `frame-ancestors` in the `Content-Security-Policy`.",
        },
    },
    group: "technical",
    id: "technical-security-headers-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Startseite `{url}` sendet {count} der 6 geprüften Sicherheits-Header nicht. Es fehlen {missing}.",
            recommendation:
                "Die fehlenden Header am Webserver oder beim Hosting setzen. Eine Content-Security-Policy vor dem Einsatz testen, weil sie Skripte und Bilder blockieren kann, die die Seite benötigt.",
            title: "Sicherheits-Header fehlen",
        },
        en: {
            observation: "The start page `{url}` does not send {count} of the 6 security headers checked. Missing are {missing}.",
            recommendation:
                "Set the missing headers on the web server or at the host. A Content-Security-Policy needs testing because it can block scripts and images the page needs.",
            title: "Security headers are missing",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default securityHeadersMissing;
