import type { HttpScan } from "@/lib/site-check/http-types";
import { hasTlsRptRecord, MAIL_TRANSPORT_BASIS, mtaStsVerdict, withMailTransport } from "@/lib/site-check/rules/technical/mail-transport";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The domain publishes an MTA-STS record and no TLS-RPT record. Without MTA-STS there is no policy to report on, so the rule says nothing then. When the MTA-STS lookup gave no answer
 * the rule is silent too (the MTA-STS rule says that gap); when the TLS-RPT lookup gave none, this rule says so.
 */

const tlsRptMissing: RuleDefinition<HttpScan> = {
    basis: MAIL_TRANSPORT_BASIS,
    evaluate: (scan) => {
        const sts = scan.domainRecords?.mtaSts;

        if (sts?.status !== "ok" || mtaStsVerdict(sts.records) !== "present") {
            return [];
        }

        return withMailTransport(scan, "tlsRpt", true, (answer, records) =>
            hasTlsRptRecord(answer.records) ? [] : [{ state: "found", values: { domain: records.domain } }],
        );
    },
    fix: {
        change: {
            de: "Beim DNS-Anbieter einen TXT-Eintrag unter `_smtp._tls` anlegen, der eine Adresse für die Berichte nennt. Die Berichte kommen als Dateien täglich von den Mailservern, die an die Domain senden.",
            en: "At the DNS provider, add a TXT record under `_smtp._tls` that names an address for the reports. The reports arrive as files every day from the mail servers that send to the domain.",
        },
        examples: [
            {
                code: '_smtp._tls.example.com.  IN  TXT  "v=TLSRPTv1; rua=mailto:tls-reports@example.com"',
                language: "dns",
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short TXT _smtp._tls.<domain>` zeigt eine Zeile, die mit `v=TLSRPTv1` beginnt.",
            en: "`dig +short TXT _smtp._tls.<domain>` shows a line that starts with `v=TLSRPTv1`.",
        },
    },
    group: "technical",
    id: "technical-tls-rpt-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Domain `{domain}` hat einen MTA-STS-Eintrag, aber keinen TLS-RPT-Eintrag. Absender können dann nicht melden, wenn sie E-Mails an die Domain nicht verschlüsselt zustellen konnten, und der Fehler fällt erst spät auf.",
            recommendation: "Einen TLS-RPT-Eintrag mit einer Adresse für die Berichte anlegen.",
            title: "Die Domain hat keinen TLS-RPT-Eintrag",
        },
        en: {
            observation:
                "The domain `{domain}` has an MTA-STS record but no TLS-RPT record. Senders then cannot report when they could not deliver e-mail to the domain encrypted, and the failure is noticed late.",
            recommendation: "Add a TLS-RPT record with an address for the reports.",
            title: "The domain has no TLS-RPT record",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-mail-transport",
};

export default tlsRptMissing;
