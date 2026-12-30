import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasTaxId, isSmallBusiness, vatIdMalformed, vatIdPlaceholder } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintVatIdQuestionRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 6")],
    evaluate: (input) =>
        onPage(input, "imprint", ({ text, url }) => {
            const isAnswered = hasTaxId(text) || isSmallBusiness(text) || vatIdPlaceholder(text) !== undefined || vatIdMalformed(text) !== undefined;

            return isAnswered ? undefined : ask({ url });
        }),
    fix: {
        change: {
            de: "Klären, ob eine Umsatzsteuer-Identifikationsnummer oder Wirtschafts-Identifikationsnummer besteht, und sie dann im Impressum angeben. Die Steuernummer ist keine von beiden. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether a VAT identification number or a business identification number exists and, if so, state it in the imprint. The tax number is neither of them. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Das Impressum nennt die Nummer, oder es ist dokumentiert, dass keine besteht.",
            en: "The imprint states the number, or it is documented that none exists.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-vat-id-question",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde keine Umsatzsteuer-Identifikationsnummer gefunden. DDG § 5 Abs. 1 Nr. 6 verlangt die Nummer nur, wenn der Anbieter eine Umsatzsteuer-Identifikationsnummer oder eine Wirtschafts-Identifikationsnummer besitzt. Ob eine vorhanden ist, lässt sich aus dem Seitentext nicht erkennen.",
            recommendation: [
                "Klären, ob eine Umsatzsteuer-Identifikationsnummer oder eine Wirtschafts-Identifikationsnummer vorhanden ist, und sie dann angeben. Die Steuernummer ist keine dieser Nummern.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zur Umsatzsteuer-Identifikationsnummer im Impressum",
        },
        en: {
            observation:
                "No VAT identification number was found on `{url}`. DDG § 5(1) no. 6 asks for the number only if the provider holds a VAT identification number or a business identification number. The page text cannot show whether one exists.",
            recommendation: [
                "Find out whether a VAT identification number or a business identification number exists and state it if so. The tax number is neither of them.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about the VAT identification number in the imprint",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-imprint",
};

export default imprintVatIdQuestionRule;
