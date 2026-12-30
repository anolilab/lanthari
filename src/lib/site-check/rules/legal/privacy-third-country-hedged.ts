import type { LegalInput } from "@/lib/site-check/legal/input";
import { transferWithoutSafeguard } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyThirdCountryHedgedRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe f")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            const quote = transferWithoutSafeguard(page.text);

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung die Übermittlung in Drittländer konkret benennen, mit Angemessenheitsbeschluss oder Garantie. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the transfer to third countries specifically, with the adequacy decision or the safeguard. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt zu jeder Übermittlung in ein Drittland die Grundlage oder Garantie.",
            en: "For every transfer to a third country the privacy policy names the basis or the safeguard.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-third-country-hedged",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` nennt der Text ein Drittland, zum Beispiel „{quote}“. Ein Angemessenheitsbeschluss oder eine Garantie wie Standardvertragsklauseln wurde dazu nicht gefunden. Art. 13 Abs. 1 Buchstabe f DSGVO nennt diese Angaben.",
            recommendation: ["Prüfen, ob sich die Übermittlung und ihre Garantie konkret benennen lassen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Die Datenschutzerklärung nennt ein Drittland, aber keine Garantie",
        },
        en: {
            observation:
                "On `{url}` the text names a third country, for example “{quote}”. No adequacy decision and no safeguard such as standard contractual clauses was found for it. Art. 13(1)(f) GDPR names these details.",
            recommendation: ["Check whether the transfer and its safeguard can be named specifically.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The privacy policy names a third country but no safeguard",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyThirdCountryHedgedRule;
