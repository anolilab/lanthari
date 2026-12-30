import type { HttpScan } from "@/lib/site-check/http-types";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the start page was served over TLS 1.3. The checker refuses anything below TLS 1.2, so older versions show up as an unreachable page, not as a value. */

const tlsModern: RuleDefinition<HttpScan> = {
    basis: [{ kind: "convention", reference: "TLS 1.3 is the current protocol version", referenceDe: "TLS 1.3 ist die aktuelle Version des Protokolls" }],
    evaluate: (scan) => withStartPage(scan, (start) => (start.tls === "TLSv1.3" ? [{ severity: "ok", state: "ok", values: { tls: "TLS 1.3" } }] : [])),
    group: "technical",
    id: "technical-tls-modern",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Verbindung zur Startseite nutzt {tls}.",
            recommendation: "Nichts zu tun.",
            title: "Die Verbindung ist modern verschlüsselt",
        },
        en: {
            observation: "The connection to the start page uses {tls}.",
            recommendation: "Nothing to do.",
            title: "The connection uses modern encryption",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default tlsModern;
