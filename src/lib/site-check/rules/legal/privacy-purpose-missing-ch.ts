import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasPurpose } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { dsg19 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A search for the words that name a purpose in the privacy policy, with DSG Art. 19 Abs. 2 Bst. b as the basis. The German rules have no counterpart: the GDPR items they look for are other ones. */
const privacyPurposeMissingChRule: RuleDefinition<LegalInput> = {
    basis: [dsg19("Abs. 2 Bst. b")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasPurpose(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "In der Datenschutzerklärung für jede Bearbeitung von Personendaten den Zweck nennen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the purpose of each processing of personal data. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt zu jeder Bearbeitung den Zweck.",
            en: "The privacy policy names the purpose of each processing.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-purpose-missing-ch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt keines der Wörter Zweck, dient oder dienen vor. Art. 19 Abs. 2 Bst. b DSG nennt den Bearbeitungszweck. Ob die Erklärung den Zweck anders ausdrückt, sagt die Suche nicht.",
            recommendation: ["Prüfen, ob zu jeder Bearbeitung der Zweck genannt ist.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurde kein Bearbeitungszweck per Textsuche gefunden",
        },
        en: {
            observation:
                "None of the words purpose, serves or serve (in German: Zweck, dient, dienen) appears on `{url}`. Art. 19 para. 2 let. b DSG names the purpose of the processing. The search does not say whether the policy expresses the purpose in other words.",
            recommendation: ["Check that the purpose is named for each processing.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No purpose of processing found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "medium",
    stepKey: "legal-privacy-ch",
};

export default privacyPurposeMissingChRule;
