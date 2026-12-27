import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasConsentMention, hasWithdrawalMention } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, notRun, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyWithdrawalMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("2 Buchstabe c")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            if (!hasConsentMention(page.text)) {
                return notRun("not-applicable", "not-triggered", page.url);
            }

            return hasWithdrawalMention(page.text) ? undefined : notFound({ url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung das Recht nennen, erteilte Einwilligungen jederzeit zu widerrufen, und angeben, wie das geht. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the right to withdraw consent at any time and say how to do it. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung enthält einen Absatz zum Widerruf der Einwilligung mit dem Weg dafür.",
            en: "The privacy policy contains a paragraph on withdrawing consent, including how to do it.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-withdrawal-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt das Wort Einwilligung vor, aber nicht das Wort Widerruf. Art. 13 Abs. 2 Buchstabe c DSGVO nennt bei Einwilligungen das Recht, sie jederzeit zu widerrufen.",
            recommendation: ["Prüfen, ob das Recht zum Widerruf und der Weg dahin genannt sind.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde das Widerrufsrecht per Textsuche nicht gefunden",
        },
        en: {
            observation:
                "The word consent appears on `{url}` but not the word withdrawal. For consents Art. 13(2)(c) GDPR names the right to withdraw them at any time.",
            recommendation: ["Check that the right to withdraw and how to do it are named.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The right to withdraw consent was not found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyWithdrawalMissingRule;
