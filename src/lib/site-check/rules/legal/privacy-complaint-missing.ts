import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasComplaintRight } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyComplaintMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("2 Buchstabe d")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasComplaintRight(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung das Recht auf Beschwerde bei einer Aufsichtsbehörde nennen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the right to lodge a complaint with a supervisory authority. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung enthält einen Absatz zum Beschwerderecht bei einer Aufsichtsbehörde.",
            en: "The privacy policy contains a paragraph on the right to lodge a complaint with a supervisory authority.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-complaint-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommen die Wörter Beschwerde und Aufsichtsbehörde nicht zusammen vor. Art. 13 Abs. 2 Buchstabe d DSGVO nennt das Bestehen eines Beschwerderechts bei einer Aufsichtsbehörde.",
            recommendation: ["Prüfen, ob das Beschwerderecht bei einer Aufsichtsbehörde genannt ist.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde das Beschwerderecht per Textsuche nicht gefunden",
        },
        en: {
            observation:
                "The words complaint and supervisory authority do not appear together on `{url}`. Art. 13(2)(d) GDPR names the existence of a right to lodge a complaint with a supervisory authority.",
            recommendation: ["Check that the right to lodge a complaint with a supervisory authority is named.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The right to lodge a complaint was not found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyComplaintMissingRule;
