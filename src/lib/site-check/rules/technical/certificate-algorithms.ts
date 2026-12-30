import type { HttpScan } from "@/lib/site-check/http-types";
import { CERTIFICATE_BASIS, describeKey, weakParts } from "@/lib/site-check/rules/technical/certificate-key";
import { dateOf } from "@/lib/site-check/rules/technical/expiry";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Information, not a finding: the key and signature algorithm of the start page's certificate and the date it ends, with the note that certificates with post-quantum signatures are not yet
 * available for public websites. It is silent when `technical-certificate-algorithm-weak` reports a weak algorithm or could not read one. Its severity is `ok`: there is nothing to do.
 */

const certificateAlgorithms: RuleDefinition<HttpScan> = {
    basis: CERTIFICATE_BASIS,
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const { certificate } = start;
            const leaf = certificate?.chain?.[0];

            // Silent next to a finding, and for a chain with a signature that was not read: the information would print a value it does not have.
            if (
                certificate === undefined ||
                leaf?.signature === undefined ||
                certificate.chain?.some((key) => weakParts(key).length > 0 || key.signature === undefined) === true
            ) {
                return [];
            }

            return [
                {
                    severity: "ok",
                    state: "ok",
                    values: { date: dateOf(certificate.validTo), key: describeKey(leaf), signature: leaf.signature, url: start.finalUrl },
                },
            ];
        }).filter((result) => result.state !== "not-tested"),
    group: "technical",
    id: "technical-certificate-algorithms",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Das Zertifikat, das `{url}` ausliefert, nutzt den Schlüssel {key} mit der Signatur {signature} und gilt bis zum {date}. Zertifikate mit Verfahren gegen Quantencomputer (ML-DSA nach FIPS 204, SLH-DSA nach FIPS 205) sind für öffentliche Websites noch nicht verfügbar. Das ist kein Mangel der Website. Eine Fälschung von Zertifikaten wäre erst ab dem Tag möglich, an dem ein solcher Rechner existiert, und nicht rückwirkend.",
            recommendation: "Nichts zu tun.",
            title: "Schlüssel und Signatur des Zertifikats",
        },
        en: {
            observation:
                "The certificate that `{url}` serves uses the key {key} with the signature {signature} and is valid until {date}. Certificates with algorithms against quantum computers (ML-DSA under FIPS 204, SLH-DSA under FIPS 205) are not yet available for public websites. That is no shortcoming of the website. Forging certificates would be possible only from the day such a machine exists, and not retroactively.",
            recommendation: "Nothing to do.",
            title: "Key and signature of the certificate",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-tls",
};

export default certificateAlgorithms;
