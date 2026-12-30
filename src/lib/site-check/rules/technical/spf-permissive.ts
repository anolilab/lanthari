import type { HttpScan } from "@/lib/site-check/http-types";
import { MAIL_BASIS, spfVerdict, withMailRecord } from "@/lib/site-check/rules/technical/mail";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The SPF record ends in `+all`, `all` or `?all`: it lets any sender pass or says nothing about the others. */

const spfPermissive: RuleDefinition<HttpScan> = {
    basis: MAIL_BASIS,
    evaluate: (scan) =>
        withMailRecord(scan, "spf", false, (texts, mail) => {
            const verdict = spfVerdict(texts);

            return verdict.kind === "permissive" ? [{ state: "found", values: { domain: mail.domain, ending: verdict.ending } }] : [];
        }),
    fix: {
        change: {
            de: "Den SPF-Eintrag so ändern, dass er mit `-all` (streng) oder `~all` (Verdachtsfall) endet statt mit `+all` oder `?all`. Vorher prüfen, dass alle Dienste, die für die Domain senden, im Eintrag stehen.",
            en: "Change the SPF record so that it ends with `-all` (strict) or `~all` (soft fail) instead of `+all` or `?all`. First check that every service that sends for the domain is listed in the record.",
        },
        examples: [
            {
                code: 'example.com.  IN  TXT  "v=spf1 include:_spf.mailprovider.example ~all"',
                language: "dns",
            },
        ],
        location: "hosting",
        verify: {
            de: "`dig +short TXT <domain>` zeigt einen SPF-Eintrag, der mit `-all` oder `~all` endet.",
            en: "`dig +short TXT <domain>` shows an SPF record that ends with `-all` or `~all`.",
        },
    },
    group: "technical",
    id: "technical-spf-permissive",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Der SPF-Eintrag der Domain `{domain}` endet mit {ending}. Ein Eintrag, der so endet, lässt jeden Absender durch oder trifft keine Aussage über fremde Absender.",
            recommendation: "Den Eintrag mit `-all` oder `~all` abschließen, nachdem alle Dienste eingetragen sind, die für die Domain senden.",
            title: "Der SPF-Eintrag schließt keinen Absender aus",
        },
        en: {
            observation:
                "The SPF record of the domain `{domain}` ends with {ending}. A record that ends like this lets every sender pass or says nothing about foreign senders.",
            recommendation: "End the record with `-all` or `~all` once every service that sends for the domain is listed.",
            title: "The SPF record rules out no sender",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-mail",
};

export default spfPermissive;
