import type { HttpScan } from "@/lib/site-check/http-types";
import { dateOf, domainUrgency, scanTime } from "@/lib/site-check/rules/technical/expiry";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The domain's registration ends soon: less than 60 days is medium, less than 14 days is high. The date comes from the
 * registry's RDAP service, which only a service run asks. A registry that publishes no date (DENIC for `.de`) gives no
 * observation. A lookup that failed is reported as not tested and never fails the run.
 */

const domainExpiry: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "A domain that is not renewed by its end date stops resolving",
            referenceDe: "Eine Domain, die bis zu ihrem Enddatum nicht verlängert wird, ist nicht mehr erreichbar",
        },
    ],
    evaluate: (scan) => {
        const lookup = scan.domainExpiry;

        if (lookup === undefined || lookup.status === "no-date") {
            return [];
        }

        if (lookup.status === "failed") {
            return [notTestedResult([lookup.domain], "lookup-failed")];
        }

        const urgency = domainUrgency(lookup.expiresOn, scanTime(scan));

        return urgency === "high" || urgency === "medium"
            ? [{ severity: urgency, state: "found", values: { date: dateOf(lookup.expiresOn), domain: lookup.domain } }]
            : [];
    },
    fix: {
        change: {
            de: "Die Domain beim Registrar verlängern und die automatische Verlängerung einschalten. Prüfen, dass eine gültige Zahlungsart hinterlegt ist und die Erinnerungs-Mails an eine Adresse gehen, die jemand liest.",
            en: "Renew the domain at the registrar and turn on automatic renewal. Check that a valid payment method is on file and that reminder emails go to an address someone reads.",
        },
        location: "process",
        verify: {
            de: "Beim Registrar oder in einer Abfrage des Registers (RDAP oder whois) steht ein Ablaufdatum, das deutlich nach dem heutigen Tag liegt.",
            en: "The registrar or a registry lookup (RDAP or whois) shows an expiry date well after today.",
        },
    },
    group: "technical",
    id: "technical-domain-expiry",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Registrierung der Domain `{domain}` endet nach den Angaben des Registers am {date}. Danach ist die Website unter dieser Adresse nicht mehr erreichbar, und die E-Mail-Adressen der Domain funktionieren nicht mehr.",
            recommendation: "Die Domain beim Registrar verlängern und die automatische Verlängerung einschalten.",
            title: "Die Domain läuft bald ab",
        },
        en: {
            observation:
                "According to the registry, the registration of the domain `{domain}` ends on {date}. After that the site can no longer be reached at this address, and the domain's email addresses stop working.",
            recommendation: "Renew the domain at the registrar and turn on automatic renewal.",
            title: "The domain expires soon",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-expiry",
};

export default domainExpiry;
