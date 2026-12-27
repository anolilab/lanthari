import type { HttpScan } from "@/lib/site-check/http-types";
import { DNSSEC_ALGORITHM_BASIS, dnssecAlgorithms } from "@/lib/site-check/rules/technical/dnssec-algorithm";
import { withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The domain's DS record names only an algorithm or a DS digest that the IANA registries mark as "MUST NOT" or "NOT RECOMMENDED" for new signatures (RSASHA1 and its NSEC3 variant, DSA, RSAMD5, GOST,
 * a SHA-1 digest in the DS record), and no current one next to it (during a key rollover both appear). A failed DS lookup is said once by `technical-dnssec-missing`.
 */

const dnssecAlgorithmLegacy: RuleDefinition<HttpScan> = {
    basis: DNSSEC_ALGORITHM_BASIS,
    evaluate: (scan) =>
        withDomainRecord(scan, "dnssec", false, (answer, records) => {
            const found = dnssecAlgorithms(answer);

            return found === undefined || found.legacy === ""
                ? []
                : [{ state: "found", values: { domain: records.domain, legacy: found.legacy, used: found.used } }];
        }),
    fix: {
        change: {
            de: "Beim DNS-Anbieter auf einen aktuellen Algorithmus umstellen, am besten ECDSA mit P-256 (Algorithmus 13) oder Ed25519 (Algorithmus 15), und den neuen DS-Eintrag mit der Prüfsumme SHA-256 bei der Registrierungsstelle hinterlegen. Den alten Eintrag erst entfernen, wenn der neue sichtbar ist, damit die Kette nicht bricht.",
            en: "At the DNS provider, switch to a current algorithm, best ECDSA with P-256 (algorithm 13) or Ed25519 (algorithm 15), and place the new DS record with the SHA-256 digest with the registry. Remove the old record only once the new one is visible, so the chain does not break.",
        },
        examples: [
            {
                code: "example.com.  IN  DS  12345 13 2 <SHA-256 digest from the DNS provider>",
                language: "dns",
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short DS <domain>` zeigt Zeilen mit dem Algorithmus 13 oder 15 und dem Prüfsummentyp 2 und keine Zeile mit den Algorithmen 1, 3, 5, 6, 7, 10 oder 12 oder dem Prüfsummentyp 1.",
            en: "`dig +short DS <domain>` shows lines with algorithm 13 or 15 and digest type 2 and no line with algorithms 1, 3, 5, 6, 7, 10 or 12 or digest type 1.",
        },
    },
    group: "technical",
    id: "technical-dnssec-algorithm-legacy",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Der DS-Eintrag der Domain `{domain}` nennt {used}. Die Liste der IANA stuft davon {legacy} für neue Signaturen als verboten oder nicht empfohlen ein.",
            recommendation: "Auf einen aktuellen DNSSEC-Algorithmus und eine SHA-256-Prüfsumme im DS-Eintrag umstellen.",
            title: "Der DS-Eintrag nennt einen veralteten Algorithmus",
        },
        en: {
            observation:
                "The DS record of the domain `{domain}` names {used}. The IANA registry marks {legacy} among them as not to be used or not recommended for new signatures.",
            recommendation: "Switch to a current DNSSEC algorithm and a SHA-256 digest in the DS record.",
            title: "The DS record names an outdated algorithm",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-domain-records",
};

export default dnssecAlgorithmLegacy;
