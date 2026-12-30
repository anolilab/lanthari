import type { HttpScan } from "@/lib/site-check/http-types";
import { CAA_BASIS, restrictsIssuance, withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * No name from the site's host up to its registrable domain has a CAA record with the tag `issue` or `issuewild` (RFC 8659 section 3: the lookup climbs the tree and the nearest record set decides, and
 * a set with only `iodef` restricts nothing). Without one, no certificate authority is held back by the domain. This rule also says when the lookup could not be made: an answer that did not come is not an empty answer.
 */

const caaMissing: RuleDefinition<HttpScan> = {
    basis: CAA_BASIS,
    evaluate: (scan) =>
        withDomainRecord(scan, "caa", true, (answer, records) =>
            restrictsIssuance(answer.records) ? [] : [{ state: "found", values: { domain: records.domain } }],
        ),
    fix: {
        change: {
            de: "Beim DNS-Anbieter der Domain einen CAA-Eintrag mit dem Tag `issue` für die Zertifizierungsstelle anlegen, die das Zertifikat ausstellt. Ihr Name steht im Zertifikat unter Aussteller, ihre CAA-Kennung in ihrer Dokumentation. Wer Wildcard-Zertifikate nutzt, ergänzt `issuewild`. Dabei jede Zertifizierungsstelle aufnehmen, die der Server, das CDN oder der Hoster nutzt oder bei einem Wechsel nutzen kann. Fehlt eine, scheitert die nächste Erneuerung des Zertifikats.",
            en: "At the domain's DNS provider, add a CAA record with the tag `issue` for the certificate authority that issues the certificate. Its name is in the certificate under issuer, its CAA identifier in its documentation. Whoever uses wildcard certificates adds `issuewild`. Include every certificate authority that the server, the CDN or the host uses or may use after a change. If one is missing, the next renewal of the certificate fails.",
        },
        examples: [
            {
                code: 'example.com.  IN  CAA  0 issue "letsencrypt.org"',
                language: "dns",
                note: {
                    de: "`letsencrypt.org` ist die Kennung der Zertifizierungsstelle Let's Encrypt. Bei einer anderen Stelle steht die Kennung in deren Anleitung.",
                    en: "`letsencrypt.org` is the identifier of the certificate authority Let's Encrypt. For another authority the identifier is in its documentation.",
                },
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short CAA <domain>` zeigt mindestens eine Zeile mit `issue`.",
            en: "`dig +short CAA <domain>` shows at least one line with `issue`.",
        },
    },
    group: "technical",
    id: "technical-caa-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}` ist im DNS kein CAA-Eintrag mit `issue` oder `issuewild` zu finden, weder beim Namen der Website noch darüber bis zur Domain. Damit ist nicht eingeschränkt, welche Zertifizierungsstellen ein Zertifikat für die Domain ausstellen dürfen. Der Eintrag ist ein optionales Verfahren, eine Pflicht gibt es nicht.",
            recommendation: "Einen CAA-Eintrag anlegen, der nur die Zertifizierungsstelle erlaubt, die das Zertifikat ausstellt.",
            title: "Die Domain hat keinen CAA-Eintrag",
        },
        en: {
            observation:
                "No CAA record with `issue` or `issuewild` is found in the DNS for the domain `{domain}`, neither at the site's name nor above it up to the domain. So nothing limits which certificate authorities may issue a certificate for the domain. The record is an optional mechanism, there is no obligation.",
            recommendation: "Add a CAA record that allows only the certificate authority that issues the certificate.",
            title: "The domain has no CAA record",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-domain-records",
};

export default caaMissing;
