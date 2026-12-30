import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasLegalBasis } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyLegalBasisMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe c")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasLegalBasis(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung für jeden Zweck der Verarbeitung die Rechtsgrundlage nennen, zum Beispiel mit Verweis auf Art. 6 Abs. 1 DSGVO. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the legal basis for every purpose of the processing, for example with a reference to Art. 6(1) GDPR. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Jeder in der Datenschutzerklärung genannte Zweck ist mit einer Rechtsgrundlage verbunden.",
            en: "Every purpose named in the privacy policy is paired with a legal basis.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-legal-basis-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt keine Angabe wie Art. 6 Abs. 1 vor. Art. 13 Abs. 1 Buchstabe c DSGVO nennt Zwecke und Rechtsgrundlage der Verarbeitung.",
            recommendation: ["Prüfen, ob zu jedem Zweck die Rechtsgrundlage genannt ist.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde keine Rechtsgrundlage per Textsuche gefunden",
        },
        en: {
            observation: "No reference such as Art. 6(1) appears on `{url}`. Art. 13(1)(c) GDPR names the purposes and the legal basis of the processing.",
            recommendation: ["Check that the legal basis is named for every purpose.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No legal basis found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyLegalBasisMissingRule;
