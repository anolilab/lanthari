import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasAutomatedDecisionNote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyAutomatedDecisionQuestionRule: RuleDefinition<LegalInput> = {
    basis: [art13("2 Buchstabe f")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasAutomatedDecisionNote(page.text) ? undefined : ask({ url: page.url }))),
    fix: {
        change: {
            de: "Klären, ob automatisierte Entscheidungen oder Profiling eingesetzt werden, und die Datenschutzerklärung entsprechend ergänzen oder ausdrücklich erklären, dass es keine gibt. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether automated decisions or profiling are used and add this to the privacy policy, or state explicitly that there are none. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung enthält einen Absatz zu automatisierten Entscheidungen und Profiling.",
            en: "The privacy policy contains a paragraph on automated decisions and profiling.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-automated-decision-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommen weder das Wort Profiling noch eine Aussage zu automatisierten Entscheidungen vor. Art. 13 Abs. 2 Buchstabe f DSGVO nennt das Bestehen einer automatisierten Entscheidungsfindung einschließlich Profiling. Ob die Seite so etwas einsetzt, sagt die Suche nicht.",
            recommendation: [
                "Klären, ob automatisierte Entscheidungen oder Profiling eingesetzt werden, und die Datenschutzerklärung dann ergänzen oder das Fehlen ausdrücklich nennen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zu automatisierten Entscheidungen in der Datenschutzerklärung",
        },
        en: {
            observation:
                "Neither the word profiling nor a statement on automated decisions appears on `{url}`. Art. 13(2)(f) GDPR names the existence of automated decision-making including profiling. The search does not say whether the site uses any.",
            recommendation: [
                "Find out whether automated decisions or profiling are used and add to the privacy policy, or state explicitly that there are none.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about automated decisions in the privacy policy",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyAutomatedDecisionQuestionRule;
