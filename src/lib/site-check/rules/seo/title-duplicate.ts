import type { HttpScan } from "@/lib/site-check/http-types";
import { duplicatesOf } from "@/lib/site-check/rules/seo/duplicates";
import { checkAcrossPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE08, second part: several pages share one title. One result for each title that more than one page has, which names the pages (`seo/duplicates.ts`). */

const titleDuplicate: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Search engine documentation on titles", referenceDe: "Dokumentation der Suchmaschinen zu Titeln" }],
    evaluate: (scan) => checkAcrossPages(scan, (pages) => duplicatesOf(pages, (parsed) => parsed.title)),
    fix: {
        change: {
            de: "Im `<title>`-Element jeder Seite einen eigenen Titel setzen, der ihren Inhalt beschreibt.",
            en: "Set its own title in the `<title>` element of every page, describing its content.",
        },
        location: "html",
        verify: {
            de: "Die `<title>`-Elemente im Quelltext der betroffenen Seiten sind voneinander verschieden.",
            en: "The `<title>` elements in the source of the affected pages differ from each other.",
        },
    },
    group: "seo",
    id: "seo-title-duplicate",
    kind: "measured",
    messages: {
        de: {
            observation: "Der Titel `{quote}` steht auf {count} Seiten: {listedDe}.",
            recommendation: "Jeder Seite einen eigenen Titel geben, der ihren Inhalt beschreibt.",
            title: "Mehrere Seiten haben denselben Titel",
        },
        en: {
            observation: "The title `{quote}` is used on {count} pages: {listedEn}.",
            recommendation: "Give every page its own title that describes its content.",
            title: "Several pages have the same title",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default titleDuplicate;
