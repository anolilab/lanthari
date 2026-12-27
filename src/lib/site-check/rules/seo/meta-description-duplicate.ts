import type { HttpScan } from "@/lib/site-check/http-types";
import { duplicatesOf } from "@/lib/site-check/rules/seo/duplicates";
import { metaContent } from "@/lib/site-check/scan/html";
import { checkAcrossPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Several pages share one meta description. One result for each description that more than one page has, which names the pages (`seo/duplicates.ts`). */

const metaDescriptionDuplicate: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on snippets",
            referenceDe: "Dokumentation der Suchmaschinen zu Textausschnitten in den Ergebnissen",
        },
    ],
    evaluate: (scan) => checkAcrossPages(scan, (pages) => duplicatesOf(pages, (parsed) => metaContent(parsed, "description"))),
    fix: {
        change: {
            de: "Im Meta-Tag `description` jeder Seite eine eigene Beschreibung setzen, die ihren Inhalt zusammenfasst.",
            en: "Set its own description in the `description` meta tag of every page, summarising its content.",
        },
        location: "html",
        verify: {
            de: "Die Meta-Tags `description` im Quelltext der betroffenen Seiten sind voneinander verschieden.",
            en: "The `description` meta tags in the source of the affected pages differ from each other.",
        },
    },
    group: "seo",
    id: "seo-meta-description-duplicate",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Meta-Beschreibung `{quote}` steht auf {count} Seiten: {listedDe}.",
            recommendation: "Jeder Seite eine eigene Beschreibung geben, die ihren Inhalt zusammenfasst.",
            title: "Mehrere Seiten haben dieselbe Meta-Beschreibung",
        },
        en: {
            observation: "The meta description `{quote}` is used on {count} pages: {listedEn}.",
            recommendation: "Give every page its own description that summarises its content.",
            title: "Several pages have the same meta description",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default metaDescriptionDuplicate;
