import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasRetention } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyRetentionMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("2 Buchstabe a")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasRetention(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung die Speicherdauer oder die Kriterien dafür nennen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the retention period or the criteria for it. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt zu den Verarbeitungen eine Dauer oder ein Löschkriterium.",
            en: "The privacy policy names a duration or a deletion criterion for the processing.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-retention-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt keines der Wörter Speicherdauer, Aufbewahrungsfrist oder gelöscht nach und keine Dauer in Tagen, Monaten oder Jahren vor. Art. 13 Abs. 2 Buchstabe a DSGVO nennt die Dauer der Speicherung oder die Kriterien dafür.",
            recommendation: ["Prüfen, ob Speicherdauer oder Kriterien dafür genannt sind.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde keine Speicherdauer per Textsuche gefunden",
        },
        en: {
            observation:
                "None of the words storage period, retention period or deleted after and no duration in days, months or years appears on `{url}`. Art. 13(2)(a) GDPR names the period for which data is stored or the criteria for it.",
            recommendation: ["Check that the retention period or the criteria for it are named.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No retention period found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyRetentionMissingRule;
