import type { HttpScan } from "@/lib/site-check/http-types";
import { metaContent } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE04, first part: a page has no meta description. */

const metaDescriptionMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on snippets",
            referenceDe: "Dokumentation der Suchmaschinen zu Textausschnitten in den Ergebnissen",
        },
    ],
    evaluate: (scan) => checkPages(scan, (page, parsed) => ((metaContent(parsed, "description") ?? "").trim() === "" ? { url: page.finalUrl } : undefined)),
    fix: {
        change: {
            de: "Im `<head>` jeder Seite ein Meta-Tag `description` mit einer kurzen, auf die Seite zugeschnittenen Beschreibung ergänzen.",
            en: "In the `<head>` of every page, add a `description` meta tag with a short description written for that page.",
        },
        examples: [{ code: '<meta name="description" content="Kurze Beschreibung dieser Seite.">', language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Seite enthält ein `<meta name=description>` mit nicht leerem `content`.",
            en: 'The page source contains a `<meta name="description">` with a non-empty `content`.',
        },
    },
    group: "seo",
    id: "seo-meta-description-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` hat keine Meta-Beschreibung. Suchmaschinen wählen dann selbst einen Textausschnitt für die Ergebnisliste.",
            recommendation: "Eine kurze, auf die Seite zugeschnittene Beschreibung im Meta-Tag `description` ergänzen.",
            title: "Eine Seite hat keine Meta-Beschreibung",
        },
        en: {
            observation: "`{url}` has no meta description. Search engines then pick a text excerpt for the results list themselves.",
            recommendation: "Add a short description written for the page in the `description` meta tag.",
            title: "A page has no meta description",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default metaDescriptionMissing;
