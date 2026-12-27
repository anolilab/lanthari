import type { HttpScan } from "@/lib/site-check/http-types";
import { MAIL_BASIS, spfVerdict, withMailRecord } from "@/lib/site-check/rules/technical/mail";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The domain handles mail (it has mail exchangers, or the imprint names an address on it) and publishes no SPF record. This rule also says when the lookups could not be made. */

const spfMissing: RuleDefinition<HttpScan> = {
    basis: MAIL_BASIS,
    evaluate: (scan) =>
        withMailRecord(scan, "spf", true, (texts, mail) => (spfVerdict(texts).kind === "missing" ? [{ state: "found", values: { domain: mail.domain } }] : [])),
    fix: {
        change: {
            de: "Beim DNS-Anbieter der Domain einen TXT-Eintrag mit dem SPF-Wert anlegen. Er nennt die Server, die für die Domain senden dürfen (meist der Mailanbieter über `include:`), und endet mit `-all` oder `~all`.",
            en: "At the domain's DNS provider, add a TXT record with the SPF value. It names the servers that may send for the domain (usually the mail provider through `include:`) and ends with `-all` or `~all`.",
        },
        examples: [
            {
                code: 'example.com.  IN  TXT  "v=spf1 include:_spf.mailprovider.example -all"',
                language: "dns",
                note: {
                    de: "Der `include:`-Wert steht in der Anleitung des Mailanbieters.",
                    en: "The `include:` value is in the mail provider's setup guide.",
                },
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short TXT <domain>` zeigt genau eine Zeile, die mit `v=spf1` beginnt.",
            en: "`dig +short TXT <domain>` shows exactly one line that starts with `v=spf1`.",
        },
    },
    group: "technical",
    id: "technical-spf-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}` ist im DNS kein SPF-Eintrag zu finden, obwohl sie E-Mails empfängt oder im Impressum als E-Mail-Adresse genannt wird. Empfänger können dann nicht prüfen, welche Server für die Domain senden dürfen.",
            recommendation: "Einen SPF-Eintrag anlegen, der die erlaubten Absender nennt und mit `-all` oder `~all` endet.",
            title: "Die Domain hat keinen SPF-Eintrag",
        },
        en: {
            observation:
                "No SPF record is found in the DNS for the domain `{domain}`, although it receives e-mail or is named in the imprint as an e-mail address. Recipients then cannot check which servers may send for the domain.",
            recommendation: "Add an SPF record that names the allowed senders and ends with `-all` or `~all`.",
            title: "The domain has no SPF record",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-mail",
};

export default spfMissing;
