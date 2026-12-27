import type { LegalInput } from "@/lib/site-check/legal/input";
import { isThirdCountryHedged, thirdCountryQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyThirdCountryHedgedRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe f")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => (isThirdCountryHedged(page.text) ? found({ quote: thirdCountryQuote(page.text) ?? "", url: page.url }) : undefined)),
    fix: {
        change: {
            de: "In der Datenschutzerklärung die Übermittlung in Drittländer konkret benennen, mit Angemessenheitsbeschluss oder Garantie, statt nur vorsichtig zu formulieren. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the transfer to third countries specifically, with the adequacy decision or the safeguard, instead of only cautious wording. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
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
                "Auf `{url}` steht zu Drittländern nur vorsichtig formulierter Text ohne Garantie, zum Beispiel „{quote}“. Art. 13 Abs. 1 Buchstabe f DSGVO nennt Angaben zu Angemessenheitsbeschluss oder Garantien.",
            recommendation: ["Prüfen, ob sich die Übermittlung und ihre Garantie konkret benennen lassen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Die Datenschutzerklärung nennt Drittländer nur im Konjunktiv",
        },
        en: {
            observation:
                "On `{url}` third countries appear only in cautious wording without a safeguard, for example “{quote}”. Art. 13(1)(f) GDPR names details on an adequacy decision or safeguards.",
            recommendation: ["Check whether the transfer and its safeguard can be named specifically.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The privacy policy mentions third countries only in hedged wording",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyThirdCountryHedgedRule;
