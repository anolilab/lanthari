import type { HttpScan } from "@/lib/site-check/http-types";
import { dmarcVerdict, MAIL_BASIS, withMailRecord } from "@/lib/site-check/rules/technical/mail";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The domain handles mail and publishes no DMARC record. This rule also says when the DMARC lookup gave no answer. */

const dmarcMissing: RuleDefinition<HttpScan> = {
    basis: MAIL_BASIS,
    evaluate: (scan) =>
        withMailRecord(scan, "dmarc", true, (texts, mail) =>
            dmarcVerdict(texts).kind === "missing" ? [{ state: "found", values: { domain: mail.domain } }] : [],
        ),
    fix: {
        change: {
            de: "Beim DNS-Anbieter einen TXT-Eintrag unter `_dmarc` anlegen. Mit `p=none` und einer Adresse für Berichte (`rua`) anfangen, die Berichte einige Wochen lesen und die Richtlinie dann auf `quarantine` und später `reject` anheben.",
            en: "At the DNS provider, add a TXT record under `_dmarc`. Start with `p=none` and an address for reports (`rua`), read the reports for a few weeks, then raise the policy to `quarantine` and later `reject`.",
        },
        examples: [
            {
                code: '_dmarc.example.com.  IN  TXT  "v=DMARC1; p=none; rua=mailto:dmarc-reports@example.com"',
                language: "dns",
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short TXT _dmarc.<domain>` zeigt einen Eintrag, der mit `v=DMARC1` beginnt.",
            en: "`dig +short TXT _dmarc.<domain>` shows a record that starts with `v=DMARC1`.",
        },
    },
    group: "technical",
    id: "technical-dmarc-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Für die Domain `{domain}` ist kein DMARC-Eintrag zu finden, obwohl sie E-Mails empfängt oder im Impressum als E-Mail-Adresse genannt wird. Empfänger erfahren dann nicht, wie sie mit Mails umgehen sollen, die die Absenderprüfung nicht bestehen.",
            recommendation: "Einen DMARC-Eintrag anlegen, zuerst mit `p=none` und einer Adresse für Berichte, später strenger.",
            title: "Die Domain hat keinen DMARC-Eintrag",
        },
        en: {
            observation:
                "No DMARC record is found for the domain `{domain}`, although it receives e-mail or is named in the imprint as an e-mail address. Recipients then do not learn how to treat mail that fails the sender check.",
            recommendation: "Add a DMARC record, first with `p=none` and an address for reports, stricter later.",
            title: "The domain has no DMARC record",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-mail",
};

export default dmarcMissing;
