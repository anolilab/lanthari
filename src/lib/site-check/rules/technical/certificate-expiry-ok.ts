import type { HttpScan } from "@/lib/site-check/http-types";
import { certificateUrgency, dateOf, scanTime } from "@/lib/site-check/rules/technical/expiry";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the certificate of the start page has more than 21 days left. It states the end date. */

const certificateExpiryOk: RuleDefinition<HttpScan> = {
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

            return certificate !== undefined && certificateUrgency(certificate, now) === "ok"
                ? [{ severity: "ok", state: "ok", values: { date: dateOf(certificate.validTo), url: start.finalUrl } }]
                : [];
        }).filter((result) => result.state !== "not-tested");
    },
    group: "technical",
    id: "technical-certificate-expiry-ok",
    kind: "measured",
    messages: {
        de: {
            observation: "Das Zertifikat, das `{url}` ausliefert, gilt bis zum {date}.",
            recommendation: "Nichts zu tun.",
            title: "Das Zertifikat der Website ist noch lange gültig",
        },
        en: {
            observation: "The certificate that `{url}` serves is valid until {date}.",
            recommendation: "Nothing to do.",
            title: "The site's certificate is valid for a good while yet",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-expiry",
};

export default certificateExpiryOk;
