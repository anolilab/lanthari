import type { HttpScan } from "@/lib/site-check/http-types";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE08, first part: a page has no title. */

const titleMissing: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Search engine documentation on titles", referenceDe: "Dokumentation der Suchmaschinen zu Titeln" }],
    evaluate: (scan) => checkPages(scan, (page, parsed) => ((parsed.title ?? "") === "" ? { url: page.finalUrl } : undefined)),
    fix: {
        change: {
            de: "Im `<head>` der Seite ein nicht leeres `<title>`-Element mit einem eigenen, beschreibenden Titel ergänzen.",
            en: "In the `<head>` of the page, add a non-empty `<title>` element with its own descriptive title.",
        },
        examples: [{ code: "<title>Leistungen | Beispiel GmbH</title>", language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Seite enthält genau ein `<title>` mit nicht leerem Text.",
            en: "The page source contains exactly one `<title>` with non-empty text.",
        },
    },
    group: "seo",
    id: "seo-title-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` hat keinen Titel im `title`-Element.",
            recommendation: "Jeder Seite einen eigenen, beschreibenden Titel geben.",
            title: "Eine Seite hat keinen Titel",
        },
        en: {
            observation: "`{url}` has no title in the `title` element.",
            recommendation: "Give every page its own descriptive title.",
            title: "A page has no title",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-metadata",
};

export default titleMissing;
