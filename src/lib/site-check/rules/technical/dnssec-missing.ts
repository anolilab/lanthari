import type { HttpScan } from "@/lib/site-check/http-types";
import { DNSSEC_BASIS, withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The registrable domain has no DS record at its parent zone, so no chain of DNSSEC signatures leads to it. The DS query is answered from the parent zone, over HTTPS by a public resolver
 * (`domain/records.server.ts`): what a broken chain below the parent would do, and the resolver's AD flag, are not looked at. A SERVFAIL, a timeout or an unreadable answer is a failed
 * lookup and "not tested", never "no DS record". This rule also says when the lookup gave no answer, and when the run did not ask (the free check, which makes no DS query).
 */

const dnssecMissing: RuleDefinition<HttpScan> = {
    basis: DNSSEC_BASIS,
    evaluate: (scan) =>
        withDomainRecord(scan, "dnssec", true, (answer, records) => (answer.signed ? [] : [{ state: "found", values: { domain: records.domain } }])),
    fix: {
        change: {
            de: "Beim DNS-Anbieter DNSSEC für die Domain einschalten. Der Anbieter erzeugt die Schlüssel und nennt den DS-Eintrag, der bei der Registrierungsstelle der Domain hinterlegt wird, meist über den Registrar. Nicht jeder Anbieter und nicht jede Endung unterstützt DNSSEC.",
            en: "At the DNS provider, turn on DNSSEC for the domain. The provider creates the keys and names the DS record, which is placed with the domain's registry, usually through the registrar. Not every provider and not every top-level domain supports DNSSEC.",
        },
        examples: [
            {
                code: "example.com.  IN  DS  12345 13 2 <digest from the DNS provider>",
                language: "dns",
                note: {
                    de: "Dieser Eintrag steht danach bei der Registrierungsstelle. Schlüsselnummer, Algorithmus und Prüfsumme nennt der DNS-Anbieter.",
                    en: "This record then stands at the registry. The DNS provider gives the key tag, the algorithm and the digest.",
                },
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short DS <domain>` zeigt mindestens eine Zeile.",
            en: "`dig +short DS <domain>` shows at least one line.",
        },
    },
    group: "technical",
    id: "technical-dnssec-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}` ist bei der übergeordneten Zone kein DS-Eintrag zu finden. Ohne ihn ist keine Kette von DNSSEC-Signaturen zur Domain eingerichtet, und ein Resolver, der Signaturen prüft, kann gefälschte DNS-Antworten für die Domain nicht erkennen. DNSSEC ist optional, nur ein Teil der Domains setzt es ein.",
            recommendation: "DNSSEC beim DNS-Anbieter einschalten und den DS-Eintrag bei der Registrierungsstelle hinterlegen, wo beide es unterstützen.",
            title: "Die Domain hat keinen DS-Eintrag für DNSSEC",
        },
        en: {
            observation:
                "No DS record is found at the parent zone for the domain `{domain}`. Without it no chain of DNSSEC signatures is set up for the domain, and a resolver that checks signatures cannot recognise forged DNS answers for the domain. DNSSEC is optional, only a part of the domains use it.",
            recommendation: "Turn on DNSSEC at the DNS provider and place the DS record with the registry, where both support it.",
            title: "The domain has no DS record for DNSSEC",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-domain-records",
};

export default dnssecMissing;
