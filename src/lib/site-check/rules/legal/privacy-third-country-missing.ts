import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasThirdCountryMention } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyThirdCountryMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe f")],
    evaluate: (input) => onPage(input, "privacy", (page) => (hasThirdCountryMention(page.text) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "Klären, ob Dienste außerhalb der EU eingebunden sind, und die Übermittlung mit Garantie dann in der Datenschutzerklärung nennen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether services based outside the EU are embedded and, if so, name the transfer with its safeguard in the privacy policy. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt jede Übermittlung in ein Drittland mit Garantie, oder es ist dokumentiert, dass keine stattfindet.",
            en: "The privacy policy names every transfer to a third country with its safeguard, or it is documented that none takes place.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-third-country-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt keines der Wörter Drittland, USA, Standardvertragsklauseln oder Data Privacy Framework vor. Art. 13 Abs. 1 Buchstabe f DSGVO nennt die Absicht einer Übermittlung in ein Drittland und die Garantien dafür. Ob die Seite Daten in ein Drittland übermittelt, sagt die Suche nicht.",
            recommendation: [
                "Prüfen, ob Dienste mit Sitz außerhalb der EU eingebunden sind, und die Übermittlung dann mit Garantie nennen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "In der Datenschutzerklärung wurde nichts zu Drittländern per Textsuche gefunden",
        },
        en: {
            observation:
                "None of the words third country, USA, standard contractual clauses or Data Privacy Framework appears on `{url}`. Art. 13(1)(f) GDPR names the intention to transfer data to a third country and the safeguards. The search does not say whether the site transfers data to a third country.",
            recommendation: [
                "Check whether services based outside the EU are embedded and name the transfer with its safeguard if so.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Nothing on third countries found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyThirdCountryMissingRule;
