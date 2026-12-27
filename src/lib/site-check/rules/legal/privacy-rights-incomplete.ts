import type { LegalInput } from "@/lib/site-check/legal/input";
import { missingRights } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyRightsIncompleteRule: RuleDefinition<LegalInput> = {
    basis: [art13("2 Buchstabe b")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            const missing = missingRights(page.text);

            return missing.length === 0 ? undefined : notFound({ count: missing.length, missing: missing.join(", "), url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung alle Betroffenenrechte nennen: Auskunft, Berichtigung, Löschung, Einschränkung, Widerspruch und Datenübertragbarkeit. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name all data subject rights: access, rectification, erasure, restriction, objection and data portability. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: { de: "Die Datenschutzerklärung nennt jedes dieser Rechte.", en: "The privacy policy names each of these rights." },
    },
    group: "legal-pages",
    id: "legal-privacy-rights-incomplete",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` fehlen {count} der in Art. 13 Abs. 2 Buchstabe b DSGVO genannten Rechte als Wort, und zwar {missing}. Die Wörter stehen so, wie sie im Gesetzestext vorkommen.",
            recommendation: [
                "Prüfen, ob Auskunft, Berichtigung, Löschung, Einschränkung, Widerspruch und Datenübertragbarkeit genannt sind.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "In der Datenschutzerklärung wurden nicht alle Betroffenenrechte per Textsuche gefunden",
        },
        en: {
            observation:
                "On `{url}` {count} of the rights named in Art. 13(2)(b) GDPR are missing as a word, namely {missing}. The words are given as they appear in the German statute text.",
            recommendation: [
                "Check that access, rectification, erasure, restriction, objection and data portability are named.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Not all data subject rights found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyRightsIncompleteRule;
