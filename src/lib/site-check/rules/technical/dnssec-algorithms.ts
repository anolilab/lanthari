import type { HttpScan } from "@/lib/site-check/http-types";
import { DNSSEC_ALGORITHM_BASIS, dnssecAlgorithms } from "@/lib/site-check/rules/technical/dnssec-algorithm";
import { withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Information, not a finding: the algorithms of a signed domain, with the note that none of them is secure against quantum computers and that the registry has no recommended algorithm that is.
 * Silent when `technical-dnssec-algorithm-legacy` reports, and when a DS record names a post-quantum algorithm, which the note would contradict. Its severity is `ok`: there is nothing to do.
 */

const dnssecAlgorithmsInfo: RuleDefinition<HttpScan> = {
    basis: DNSSEC_ALGORITHM_BASIS,
    evaluate: (scan) =>
        withDomainRecord(scan, "dnssec", false, (answer, records) => {
            const found = dnssecAlgorithms(answer);

            return found === undefined || found.legacy !== "" || found.postQuantum
                ? []
                : [{ severity: "ok", state: "ok", values: { domain: records.domain, used: found.used } }];
        }),
    group: "technical",
    id: "technical-dnssec-algorithms",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die DNSSEC-Signaturen der Domain `{domain}` nutzen nach dem DS-Eintrag {used}. Keiner dieser Algorithmen ist gegen Quantencomputer sicher. Für DNSSEC ist ML-DSA-44 zwar in der IANA-Liste eingetragen, aber nur mit der Einstufung MAY und auf Grundlage von Entwürfen (Stand 3. Dezember 2026). Das ist kein Mangel der Domain.",
            recommendation: "Nichts zu tun.",
            title: "Algorithmen der DNSSEC-Signaturen",
        },
        en: {
            observation:
                "By its DS record, the DNSSEC signatures of the domain `{domain}` use {used}. None of these algorithms is secure against quantum computers. For DNSSEC, ML-DSA-44 is entered in the IANA registry, but only with the status MAY and on the basis of drafts (as of 3 December 2026). That is no shortcoming of the domain.",
            recommendation: "Nothing to do.",
            title: "Algorithms of the DNSSEC signatures",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-domain-records",
};

export default dnssecAlgorithmsInfo;
