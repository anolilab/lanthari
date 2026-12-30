import type { HttpScan } from "@/lib/site-check/http-types";
import { dmarcVerdict, MAIL_BASIS, withMailRecord } from "@/lib/site-check/rules/technical/mail";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The DMARC policy is `none`: the record watches only and asks receivers to do nothing about mail that fails the check. */

const dmarcNone: RuleDefinition<HttpScan> = {
    basis: MAIL_BASIS,
    evaluate: (scan) =>
        withMailRecord(scan, "dmarc", false, (texts, mail) =>
            dmarcVerdict(texts).kind === "none" ? [{ state: "found", values: { domain: mail.domain } }] : [],
        ),
    fix: {
        change: {
            de: "Im DMARC-Eintrag unter `_dmarc` den Wert von `p` von `none` auf `quarantine` und, wenn die Berichte keine eigenen Absender mehr als fehlerhaft zeigen, auf `reject` ändern.",
            en: "In the DMARC record under `_dmarc`, change the value of `p` from `none` to `quarantine` and, once the reports no longer show your own senders as failing, to `reject`.",
        },
        examples: [
            {
                code: '_dmarc.example.com.  IN  TXT  "v=DMARC1; p=quarantine; rua=mailto:dmarc-reports@example.com"',
                language: "dns",
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short TXT _dmarc.<domain>` zeigt `p=quarantine` oder `p=reject`.",
            en: "`dig +short TXT _dmarc.<domain>` shows `p=quarantine` or `p=reject`.",
        },
    },
    group: "technical",
    id: "technical-dmarc-none",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Der DMARC-Eintrag der Domain `{domain}` hat die Richtlinie `p=none`. Er beobachtet nur und blockiert nichts, denn er verlangt von Empfängern keine Maßnahme bei Mails, die die Absenderprüfung nicht bestehen.",
            recommendation: "Die Richtlinie auf `quarantine` und später auf `reject` anheben, sobald die Berichte zeigen, dass die eigenen Absender bestehen.",
            title: "Der DMARC-Eintrag blockiert nichts",
        },
        en: {
            observation:
                "The DMARC record of the domain `{domain}` has the policy `p=none`. It watches only and blocks nothing: it asks receivers to take no action on mail that fails the sender check.",
            recommendation: "Raise the policy to `quarantine` and later to `reject` once the reports show that your own senders pass.",
            title: "The DMARC record blocks nothing",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-mail",
};

export default dmarcNone;
