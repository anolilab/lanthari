import type { LegalInput } from "@/lib/site-check/legal/input";
import { tmgQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5, TMG_REPEALED } from "@/lib/site-check/rules/legal/sources";
import { metaContent } from "@/lib/site-check/scan/html";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintTmgReferenceRule: RuleDefinition<LegalInput> = {
    basis: [TMG_REPEALED, ddg5("")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const quote = tmgQuote(page.text) ?? tmgQuote(metaContent(page.parsed, "description") ?? "");

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "Auf der Impressumsseite und in der Meta-Description den Verweis auf das Telemediengesetz durch § 5 DDG ersetzen.",
            en: "On the imprint page and in its meta description, replace the reference to the Telemediengesetz with § 5 DDG.",
        },
        location: "legal",
        verify: {
            de: "Weder der sichtbare Text noch die Meta-Description der Impressumsseite enthält das Wort Telemediengesetz oder die Abkürzung TMG.",
            en: "Neither the visible text nor the meta description of the imprint page contains the word Telemediengesetz or the abbreviation TMG.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-tmg-reference",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt das Telemediengesetz vor, zum Beispiel in „{quote}“. Das Telemediengesetz ist seit dem 14. Mai 2024 außer Kraft, an seine Stelle ist das Digitale-Dienste-Gesetz getreten.",
            recommendation: ["Die Angabe auf § 5 DDG umstellen, auch in der Meta-Beschreibung der Seite.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Das Impressum nennt noch das Telemediengesetz",
        },
        en: {
            observation:
                "The Telemediengesetz appears on `{url}`, for example in “{quote}”. The Telemediengesetz has been repealed since 14 May 2024 and was replaced by the Digitale-Dienste-Gesetz.",
            recommendation: ["Change the reference to § 5 DDG, also in the page's meta description.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The imprint still names the Telemediengesetz",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "legal-imprint",
};

export default imprintTmgReferenceRule;
