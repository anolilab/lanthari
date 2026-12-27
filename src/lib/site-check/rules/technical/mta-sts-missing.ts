import type { HttpScan } from "@/lib/site-check/http-types";
import { MAIL_TRANSPORT_BASIS, mtaStsVerdict, withMailTransport } from "@/lib/site-check/rules/technical/mail-transport";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The domain has mail exchangers and publishes no MTA-STS record at `_mta-sts.` plus the domain. The policy file behind it is not read (it lives on a host no verification covers).
 * This rule also says when the lookup of the record gave no answer.
 */

const mtaStsMissing: RuleDefinition<HttpScan> = {
    basis: MAIL_TRANSPORT_BASIS,
    evaluate: (scan) =>
        withMailTransport(scan, "mtaSts", true, (answer, records) =>
            mtaStsVerdict(answer.records) === "missing" ? [{ state: "found", values: { domain: records.domain } }] : [],
        ),
    fix: {
        change: {
            de: "Beim DNS-Anbieter einen TXT-Eintrag unter `_mta-sts` anlegen und unter `https://mta-sts.<domain>/.well-known/mta-sts.txt` eine Richtliniendatei bereitstellen, die die Mailserver der Domain nennt. Mit `mode: testing` anfangen, die Berichte lesen (dafür den TLS-RPT-Eintrag anlegen) und den Modus später auf `enforce` stellen. Die Kennung `id` im Eintrag bei jeder Änderung der Datei ändern.",
            en: "At the DNS provider, add a TXT record under `_mta-sts` and serve a policy file at `https://mta-sts.<domain>/.well-known/mta-sts.txt` that names the domain's mail servers. Start with `mode: testing`, read the reports (add the TLS-RPT record for that) and set the mode to `enforce` later. Change the `id` in the record whenever the file changes.",
        },
        examples: [
            {
                code: '_mta-sts.example.com.  IN  TXT  "v=STSv1; id=20261221000000"',
                language: "dns",
            },
            {
                code: "version: STSv1\nmode: testing\nmx: mail.example.com\nmax_age: 86400",
                language: "text",
                note: {
                    de: "Inhalt der Datei `mta-sts.txt`. Unter `mx` stehen die Namen der Mailserver aus den MX-Einträgen der Domain.",
                    en: "Content of the file `mta-sts.txt`. Under `mx` go the names of the mail servers from the domain's MX records.",
                },
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short TXT _mta-sts.<domain>` zeigt eine Zeile mit `v=STSv1` und `id=`, und `https://mta-sts.<domain>/.well-known/mta-sts.txt` liefert die Datei.",
            en: "`dig +short TXT _mta-sts.<domain>` shows a line with `v=STSv1` and `id=`, and `https://mta-sts.<domain>/.well-known/mta-sts.txt` serves the file.",
        },
    },
    group: "technical",
    id: "technical-mta-sts-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}`, die E-Mails empfängt, ist im DNS kein MTA-STS-Eintrag zu finden. Mailserver anderer Anbieter erfahren dann nicht, dass sie E-Mails an die Domain nur verschlüsselt zustellen sollen, und ein Angreifer im Netz kann die Verschlüsselung beim Zustellen verhindern, sofern die Domain nicht stattdessen DANE nutzt. MTA-STS ist ein optionales Verfahren, eine Pflicht gibt es nicht.",
            recommendation:
                "Einen MTA-STS-Eintrag und eine Richtliniendatei einrichten, zuerst im Modus `testing`, und einen TLS-RPT-Eintrag für die Berichte anlegen.",
            title: "Die Domain hat keinen MTA-STS-Eintrag",
        },
        en: {
            observation:
                "No MTA-STS record is found in the DNS for the domain `{domain}`, which receives e-mail. Mail servers of other providers then do not learn that they should deliver e-mail to the domain only encrypted, and an attacker on the network can prevent the encryption when mail is delivered, unless the domain uses DANE instead. MTA-STS is an optional mechanism, there is no obligation.",
            recommendation: "Set up an MTA-STS record and a policy file, first in the mode `testing`, and add a TLS-RPT record for the reports.",
            title: "The domain has no MTA-STS record",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-mail-transport",
};

export default mtaStsMissing;
