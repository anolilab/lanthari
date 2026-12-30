import type { LegalInput } from "@/lib/site-check/legal/input";
import { templateQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyTemplateTextRule: RuleDefinition<LegalInput> = {
    basis: [art13("1")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            const quote = templateQuote(page.text);

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung jede Stelle aus der Vorlage durch die eigenen Angaben ersetzen oder löschen, wenn sie nicht zutrifft. Die Angaben nennt der Betreiber, sie lassen sich nicht aus der Website ableiten.",
            en: "In the privacy policy, replace every passage left from the template with your own details, or delete it if it does not apply. The operator has to supply the details, they cannot be derived from the website.",
        },
        location: "legal",
        verify: {
            de: "Der Text enthält keine Einfügehinweise in Klammern und keine Musterangaben wie „Max Mustermann“ mehr.",
            en: "The text no longer contains insertion notes in brackets or sample details such as “Max Mustermann”.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-template-text",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht Text aus einer Vorlage, der nicht ausgefüllt wurde, zum Beispiel „{quote}“. An dieser Stelle fehlt die Angabe des Betreibers.",
            recommendation: [
                "Die eigenen Angaben eintragen und den übrigen Text auf weitere Stellen aus der Vorlage durchsehen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Die Datenschutzerklärung enthält Platzhalter aus einer Vorlage",
        },
        en: {
            observation:
                "`{url}` contains text from a template that was not filled in, for example “{quote}”. The operator's own detail is missing in this place.",
            recommendation: ["Enter your own details and go through the rest of the text for more passages from the template.", KEYWORD_CHECK_SENTENCE.en].join(
                " ",
            ),
            title: "The privacy policy contains placeholders from a template",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "legal-privacy",
};

export default privacyTemplateTextRule;
