import type { HttpScan } from "@/lib/site-check/http-types";
import { certificateUrgency, dateOf, scanTime } from "@/lib/site-check/rules/technical/expiry";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The certificate of the start page ends soon. "Soon" is relative to the certificate's own lifetime: less than a third of
 * it and less than 21 days is medium, less than a tenth and less than 7 days is high. A certificate that lives only a few
 * days and is renewed by a script is not flagged for being short-lived. The message states the end date, not a count.
 */

const certificateExpiry: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "A browser stops accepting a certificate after its end date",
            referenceDe: "Ein Browser nimmt ein Zertifikat nach seinem Enddatum nicht mehr an",
        },
    ],
    evaluate: (scan) => {
        const now = scanTime(scan);

        return withStartPage(scan, (start) => {
            const { certificate } = start;
            const urgency = certificate === undefined ? "none" : certificateUrgency(certificate, now);

            return certificate !== undefined && (urgency === "high" || urgency === "medium")
                ? [{ severity: urgency, state: "found", values: { date: dateOf(certificate.validTo), url: start.finalUrl } }]
                : [];
        }).filter((result) => result.state !== "not-tested");
    },
    fix: {
        change: {
            de: "Das Zertifikat der Website jetzt erneuern und die automatische Erneuerung beim Hosting-Anbieter oder auf dem Server einschalten. Prüfen, dass der Erneuerungsauftrag läuft und die neue Datei auch wirklich ausgeliefert wird.",
            en: "Renew the site's certificate now and turn on automatic renewal at the hosting provider or on the server. Check that the renewal job runs and that the new certificate is the one actually served.",
        },
        location: "hosting",
        verify: {
            de: "Im Browser unter Verbindungsinformationen oder mit `openssl s_client -connect <host>:443` zeigt das Zertifikat ein Enddatum, das deutlich nach dem heutigen Tag liegt.",
            en: "In the browser's connection details or with `openssl s_client -connect <host>:443`, the certificate shows an end date well after today.",
        },
    },
    group: "technical",
    id: "technical-certificate-expiry",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Das Zertifikat, das `{url}` ausliefert, endet am {date}. Danach zeigen Browser eine Warnung, und Besucher kommen nicht mehr ohne Umweg auf die Seite.",
            recommendation: "Das Zertifikat vor dem Enddatum erneuern und die automatische Erneuerung einschalten.",
            title: "Das Zertifikat der Website läuft bald ab",
        },
        en: {
            observation:
                "The certificate that `{url}` serves ends on {date}. After that, browsers show a warning and visitors can no longer reach the site without a detour.",
            recommendation: "Renew the certificate before the end date and turn on automatic renewal.",
            title: "The site's certificate expires soon",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-expiry",
};

export default certificateExpiry;
