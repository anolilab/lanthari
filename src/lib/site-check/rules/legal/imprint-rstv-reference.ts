import type { LegalInput } from "@/lib/site-check/legal/input";
import { rstvQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { MSTV_18_2, RSTV_REPEALED } from "@/lib/site-check/rules/legal/sources";
import { metaContent } from "@/lib/site-check/scan/html";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintRstvReferenceRule: RuleDefinition<LegalInput> = {
    basis: [RSTV_REPEALED, MSTV_18_2],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const quote = rstvQuote(page.text) ?? rstvQuote(metaContent(page.parsed, "description") ?? "");

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "Im Impressum und in der Meta-Description den Verweis auf den Rundfunkstaatsvertrag oder die Abkürzung RStV durch § 18 Abs. 2 Medienstaatsvertrag (MStV) ersetzen.",
            en: "On the imprint page and in its meta description, replace the reference to the Rundfunkstaatsvertrag or its abbreviation RStV with § 18 para. 2 Medienstaatsvertrag (MStV).",
        },
        location: "legal",
        verify: {
            de: "Weder der sichtbare Text noch die Meta-Description der Impressumsseite nennt den Rundfunkstaatsvertrag oder RStV als geltende Rechtsgrundlage.",
            en: "Neither the visible text nor the meta description of the imprint page names the Rundfunkstaatsvertrag or RStV as a current legal basis.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-rstv-reference",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht der Rundfunkstaatsvertrag oder die Abkürzung RStV als Rechtsgrundlage, zum Beispiel in „{quote}“. Der Medienstaatsvertrag ist am 7. November 2020 in Kraft getreten und hat den RStV aufgehoben. Die Angabe des Verantwortlichen für journalistisch-redaktionelle Inhalte steht heute in § 18 Abs. 2 MStV.",
            recommendation: ["Den Verweis auf § 18 Abs. 2 MStV umstellen, auch in der Meta-Beschreibung der Seite.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Das Impressum nennt noch den Rundfunkstaatsvertrag",
        },
        en: {
            observation:
                "`{url}` names the Rundfunkstaatsvertrag or its abbreviation RStV as a legal basis, for example in “{quote}”. The Medienstaatsvertrag entered into force on 7 November 2020 and repealed the RStV. The statement of the person responsible for journalistic and editorial content is now in § 18 para. 2 MStV.",
            recommendation: ["Change the reference to § 18 para. 2 MStV, also in the page's meta description.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The imprint still names the Rundfunkstaatsvertrag",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "legal-imprint",
};

export default imprintRstvReferenceRule;
