import type { LegalInput } from "@/lib/site-check/legal/input";
import { vatIdMalformed } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5, VAT_ID_FORMAT } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintVatIdMalformedRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 6"), VAT_ID_FORMAT],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const number = vatIdMalformed(page.text);

            return number === undefined ? undefined : found({ number, url: page.url });
        }),
    fix: {
        change: {
            de: "Im Impressum die Umsatzsteuer-Identifikationsnummer aus dem Bescheid des Bundeszentralamts für Steuern übernehmen: DE und neun Ziffern. Steht dort die Steuernummer, gehört sie nicht unter diese Bezeichnung. Die Nummer nennt der Betreiber, sie lässt sich nicht aus der Website ableiten.",
            en: "In the imprint, copy the VAT identification number from the notice of the Federal Central Tax Office: DE and nine digits. If the tax number stands there, it does not belong under this label. The operator has to supply the number, it cannot be derived from the website.",
        },
        location: "legal",
        verify: {
            de: "Hinter der Bezeichnung stehen DE und genau neun Ziffern, oder das Impressum hat keine Zeile dazu.",
            en: "The label is followed by DE and exactly nine digits, or the imprint has no line for it.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-vat-id-malformed",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht `{number}` als Umsatzsteuer-Identifikationsnummer. Eine deutsche Nummer besteht aus den Buchstaben DE und neun Ziffern. Diese Angabe hat eine andere Form, etwa durch einen Tippfehler oder weil dort die Steuernummer steht.",
            recommendation: [
                "Die Nummer mit dem Bescheid des Bundeszentralamts für Steuern vergleichen und berichtigen. Wer keine hat, löscht die Zeile. Die Steuernummer ist keine Umsatzsteuer-Identifikationsnummer.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Die Umsatzsteuer-Identifikationsnummer im Impressum hat nicht die deutsche Form",
        },
        en: {
            observation:
                "`{url}` gives `{number}` as the VAT identification number. A German number consists of the letters DE and nine digits. This one has another form, for example because of a typing error or because it is the tax number.",
            recommendation: [
                "Compare the number with the notice of the Federal Central Tax Office and correct it. If you have none, delete the line. The tax number is not a VAT identification number.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The VAT identification number in the imprint does not have the German form",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "legal-imprint",
};

export default imprintVatIdMalformedRule;
