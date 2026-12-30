import type { LegalInput } from "@/lib/site-check/legal/input";
import { tdgMdstvQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5, MDSTV_REPEALED, MSTV_18_2, TDG_REPEALED } from "@/lib/site-check/rules/legal/sources";
import { metaContent } from "@/lib/site-check/scan/html";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintTdgMdstvReferenceRule: RuleDefinition<LegalInput> = {
    basis: [TDG_REPEALED, MDSTV_REPEALED, ddg5(""), MSTV_18_2],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const quote = tdgMdstvQuote(page.text) ?? tdgMdstvQuote(metaContent(page.parsed, "description") ?? "");

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "Auf der Impressumsseite und in der Meta-Description den Verweis auf das Teledienstegesetz (TDG) durch § 5 DDG ersetzen und den auf den Mediendienste-Staatsvertrag (MDStV) durch § 18 Abs. 2 Medienstaatsvertrag (MStV).",
            en: "On the imprint page and in its meta description, replace the reference to the Teledienstegesetz (TDG) with § 5 DDG and the one to the Mediendienste-Staatsvertrag (MDStV) with § 18 para. 2 Medienstaatsvertrag (MStV).",
        },
        location: "legal",
        verify: {
            de: "Weder der sichtbare Text noch die Meta-Description der Impressumsseite nennt das TDG oder den MDStV als geltende Rechtsgrundlage.",
            en: "Neither the visible text nor the meta description of the imprint page names the TDG or the MDStV as a current legal basis.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-tdg-mdstv-reference",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht das Teledienstegesetz (TDG) oder der Mediendienste-Staatsvertrag (MDStV) als Rechtsgrundlage, zum Beispiel in „{quote}“. Beide sind seit dem 1. März 2007 aufgehoben. Die Pflichtangaben stehen heute in § 5 DDG, die Angabe des Verantwortlichen für journalistisch-redaktionelle Inhalte in § 18 Abs. 2 MStV.",
            recommendation: [
                "Den Verweis auf die heutige Vorschrift umstellen, auch in der Meta-Beschreibung der Seite. Ein so alter Verweis ist ein Anlass, das ganze Impressum durchzusehen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Das Impressum nennt noch das Teledienstegesetz oder den Mediendienste-Staatsvertrag",
        },
        en: {
            observation:
                "`{url}` names the Teledienstegesetz (TDG) or the Mediendienste-Staatsvertrag (MDStV) as a legal basis, for example in “{quote}”. Both have been repealed since 1 March 2007. The mandatory details are now in § 5 DDG, the statement of the person responsible for journalistic and editorial content in § 18 para. 2 MStV.",
            recommendation: [
                "Change the reference to the present provision, also in the page's meta description. A reference this old is a reason to go through the whole imprint.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The imprint still names the Teledienstegesetz or the Mediendienste-Staatsvertrag",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "legal-imprint",
};

export default imprintTdgMdstvReferenceRule;
