import type { HttpScan } from "@/lib/site-check/http-types";
import { DNSSEC_BASIS, withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: a DS record is published for the registrable domain at its parent zone. Whether the signatures below it are valid is not read. */

const dnssecOk: RuleDefinition<HttpScan> = {
    basis: DNSSEC_BASIS,
    evaluate: (scan) =>
        withDomainRecord(scan, "dnssec", false, (answer, records) =>
            answer.signed ? [{ severity: "ok", state: "ok", values: { domain: records.domain } }] : [],
        ),
    group: "technical",
    id: "technical-dnssec-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}` ist bei der übergeordneten Zone ein DS-Eintrag veröffentlicht. Ob die Signaturen der Domain darunter stimmen und ob ein Resolver sie als gültig prüft, liest dieser Abruf nicht.",
            recommendation: "Nichts zu tun.",
            title: "Die Domain hat einen DS-Eintrag für DNSSEC",
        },
        en: {
            observation:
                "A DS record is published at the parent zone for the domain `{domain}`. Whether the domain's signatures below it are correct and whether a resolver accepts them as valid is not read by this request.",
            recommendation: "Nothing to do.",
            title: "The domain has a DS record for DNSSEC",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-domain-records",
};

export default dnssecOk;
