import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasLegitimateInterestClaim, hasLegitimateInterestText } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, notRun, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyLegitimateInterestMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 Buchstabe d")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            if (!hasLegitimateInterestClaim(page.text)) {
                return notRun("not-applicable", "not-triggered", page.url);
            }

            return hasLegitimateInterestText(page.text) ? undefined : notFound({ url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung bei jeder Verarbeitung nach Art. 6 Abs. 1 lit. f DSGVO die berechtigten Interessen benennen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, name the legitimate interests for every processing under Art. 6(1)(f) GDPR. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Zu jeder Verarbeitung nach Art. 6 Abs. 1 lit. f nennt die Datenschutzerklärung die berechtigten Interessen.",
            en: "For every processing under Art. 6(1)(f) the privacy policy names the legitimate interests.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-legitimate-interest-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` wird Art. 6 Abs. 1 Buchstabe f genannt, aber nirgends der Ausdruck berechtigte Interessen. Art. 13 Abs. 1 Buchstabe d DSGVO nennt in diesem Fall die berechtigten Interessen.",
            recommendation: ["Prüfen, ob bei jeder Verarbeitung nach Buchstabe f die berechtigten Interessen genannt sind.", KEYWORD_CHECK_SENTENCE.de].join(
                " ",
            ),
            title: "In der Datenschutzerklärung wurden die berechtigten Interessen per Textsuche nicht gefunden",
        },
        en: {
            observation: "`{url}` names Art. 6(1)(f) but never the term legitimate interests. In that case Art. 13(1)(d) GDPR names the legitimate interests.",
            recommendation: ["Check that the legitimate interests are named for every processing under point (f).", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The legitimate interests were not found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyLegitimateInterestMissingRule;
