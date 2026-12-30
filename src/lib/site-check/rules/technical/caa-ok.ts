import type { HttpScan } from "@/lib/site-check/http-types";
import { CAA_BASIS, restrictsIssuance, withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: a CAA record with the tag `issue` or `issuewild` is published for the site's host or its domain. A set with only `iodef` is none (RFC 8659 section 3). */

const caaOk: RuleDefinition<HttpScan> = {
    basis: CAA_BASIS,
    evaluate: (scan) =>
        withDomainRecord(scan, "caa", false, (answer, records) =>
            restrictsIssuance(answer.records) ? [{ severity: "ok", state: "ok", values: { count: answer.records.length, domain: records.domain } }] : [],
        ),
    group: "technical",
    id: "technical-caa-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}` ist im DNS ein CAA-Eintrag veröffentlicht. Er sagt Zertifizierungsstellen, ob sie ein Zertifikat ausstellen dürfen.",
            recommendation: "Nichts zu tun.",
            title: "Die Domain hat einen CAA-Eintrag",
        },
        en: {
            observation:
                "A CAA record is published in the DNS for the domain `{domain}`. It tells certificate authorities whether they may issue a certificate.",
            recommendation: "Nothing to do.",
            title: "The domain has a CAA record",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-domain-records",
};

export default caaOk;
