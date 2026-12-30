import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the start page, served over HTTPS, sends `Strict-Transport-Security`. */

const hstsPresent: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "guidance", reference: "Vendor documentation on HTTP security headers", referenceDe: "Herstellerdokumentation zu HTTP-Sicherheits-Headern" },
    ],
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const value = (start.headers["strict-transport-security"] ?? "").trim();

            return value !== "" && start.finalUrl.startsWith("https:")
                ? [{ severity: "ok", state: "ok", values: { url: start.finalUrl, value: truncateQuote(value) } }]
                : [];
        }),
    group: "technical",
    id: "technical-hsts-present",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Startseite `{url}` sendet `Strict-Transport-Security` mit dem Wert `{value}`.",
            recommendation: "Nichts zu tun.",
            title: "HSTS ist gesetzt",
        },
        en: {
            observation: "The start page `{url}` sends `Strict-Transport-Security` with the value `{value}`.",
            recommendation: "Nothing to do.",
            title: "HSTS is set",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default hstsPresent;
