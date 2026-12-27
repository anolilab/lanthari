import type { HttpScan } from "@/lib/site-check/http-types";
import { dateOf, domainUrgency, scanTime } from "@/lib/site-check/rules/technical/expiry";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the registry says the domain is registered for more than 60 days. It states the date. */

const domainExpiryOk: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "A domain that is not renewed by its end date stops resolving",
            referenceDe: "Eine Domain, die bis zu ihrem Enddatum nicht verlängert wird, ist nicht mehr erreichbar",
        },
    ],
    evaluate: (scan) => {
        const lookup = scan.domainExpiry;

        return lookup?.status === "found" && domainUrgency(lookup.expiresOn, scanTime(scan)) === "ok"
            ? [{ severity: "ok", state: "ok", values: { date: dateOf(lookup.expiresOn), domain: lookup.domain } }]
            : [];
    },
    group: "technical",
    id: "technical-domain-expiry-ok",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Domain `{domain}` ist nach den Angaben des Registers bis zum {date} registriert.",
            recommendation: "Nichts zu tun.",
            title: "Die Domain ist noch lange registriert",
        },
        en: {
            observation: "According to the registry, the domain `{domain}` is registered until {date}.",
            recommendation: "Nothing to do.",
            title: "The domain is registered for a good while yet",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-expiry",
};

export default domainExpiryOk;
