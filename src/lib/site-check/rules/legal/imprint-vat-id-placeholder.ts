import type { LegalInput } from "@/lib/site-check/legal/input";
import { vatIdPlaceholder } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintVatIdPlaceholderRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 6")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const number = vatIdPlaceholder(page.text);

            return number === undefined ? undefined : found({ number, url: page.url });
        }),
    fix: {
        change: {
            de: "Im Impressum den Platzhalter durch die eigene Umsatzsteuer-Identifikationsnummer oder Wirtschafts-Identifikationsnummer ersetzen. Besteht keine der beiden Nummern, die ganze Zeile löschen. Die Nummer nennt der Betreiber, sie lässt sich nicht aus der Website ableiten.",
            en: "In the imprint, replace the placeholder with your own VAT identification number or business identification number. If neither exists, delete the whole line. The operator has to supply the number, it cannot be derived from the website.",
        },
        location: "legal",
        verify: {
            de: "Das Impressum enthält die echte Nummer oder keine Zeile dazu, und die Platzhalter-Nummer kommt im Text nicht mehr vor.",
            en: "The imprint states the real number or has no line for it, and the placeholder no longer appears in the text.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-vat-id-placeholder",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht `{number}`. Eine solche Folge steht in Vorlagen als Platzhalter für die Umsatzsteuer-Identifikationsnummer. DDG § 5 Abs. 1 Nr. 6 verlangt die Nummer, wenn der Anbieter eine Umsatzsteuer-Identifikationsnummer oder eine Wirtschafts-Identifikationsnummer besitzt.",
            recommendation: [
                "Die eigene Nummer eintragen, oder die Zeile löschen, wenn es keine gibt. Die Steuernummer gehört nicht an diese Stelle.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Im Impressum steht ein Platzhalter statt der Umsatzsteuer-Identifikationsnummer",
        },
        en: {
            observation:
                "`{url}` contains `{number}`. Templates use a sequence like this as a placeholder for the VAT identification number. DDG § 5(1) no. 6 asks for the number if the provider holds a VAT identification number or a business identification number.",
            recommendation: [
                "Enter your own number, or delete the line if there is none. The tax number does not belong in this place.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The imprint has a placeholder instead of the VAT identification number",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "legal-imprint",
};

export default imprintVatIdPlaceholderRule;
