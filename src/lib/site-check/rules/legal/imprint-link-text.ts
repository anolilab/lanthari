import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { imprintLinkText } from "@/lib/site-check/rules/legal/reach";
import { ddg5, IMPRINT_LABEL } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintLinkTextRule: RuleDefinition<LegalInput> = {
    basis: [IMPRINT_LABEL, ddg5("")],
    evaluate: (input) => imprintLinkText(input),
    fix: {
        change: {
            de: "Den Linktext zum Impressum in „Impressum“ oder „Imprint“ ändern. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Change the link text of the imprint link to “Impressum” or “Imprint”. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<footer>\n  <a href="/impressum">Impressum</a>\n</footer>',
                language: "html",
                note: { de: "Der Link steht im Footer jeder Seite.", en: "The link sits in the footer of every page." },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Der Link zur Impressumsseite hat im Quelltext den sichtbaren Text Impressum oder Imprint.",
            en: "In the source, the link to the imprint page has the visible text Impressum or Imprint.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-link-text",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Der Link zu `{url}` hat den Text „{text}“ und wurde nur an der Adresse als Impressum erkannt.",
            recommendation: [
                "Den Link mit Impressum beschriften. Das Gesetz schreibt die Bezeichnung nicht vor, sie ist aber üblich und leicht erkennbar.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Der Link zum Impressum trägt eine unübliche Bezeichnung",
        },
        en: {
            observation: "The link to `{url}` has the text “{text}” and was recognised as the imprint by its address only.",
            recommendation: [
                "Label the link Imprint or Impressum. The statute does not prescribe the label, but it is customary and easy to recognise.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The imprint link has an unusual label",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-reach",
};

export default imprintLinkTextRule;
