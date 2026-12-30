import type { HttpScan } from "@/lib/site-check/http-types";
import { metaContent } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A page has no `viewport` meta tag, so a phone shows it as a shrunken desktop page. */

const viewportMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on mobile-friendly pages",
            referenceDe: "Dokumentation der Suchmaschinen zu Seiten für Mobilgeräte",
        },
    ],
    evaluate: (scan) => checkPages(scan, (page, parsed) => ((metaContent(parsed, "viewport") ?? "").trim() === "" ? { url: page.finalUrl } : undefined)),
    fix: {
        change: {
            de: "Im `<head>` jeder Seite ein Meta-Tag `viewport` mit `width=device-width, initial-scale=1` ergänzen.",
            en: "In the `<head>` of every page, add a `viewport` meta tag with `width=device-width, initial-scale=1`.",
        },
        examples: [{ code: '<meta name="viewport" content="width=device-width, initial-scale=1">', language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Seite enthält ein `<meta name=viewport>` mit `width=device-width`, und die Seite füllt auf dem Handy die Bildschirmbreite aus.",
            en: 'The page source contains a `<meta name="viewport">` with `width=device-width`, and the page fills the screen width on a phone.',
        },
    },
    group: "seo",
    id: "seo-viewport-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` hat kein Meta-Tag `viewport`. Ein Handy zeigt die Seite dann als verkleinerte Desktop-Seite.",
            recommendation: "Das Meta-Tag `viewport` mit `width=device-width, initial-scale=1` ergänzen.",
            title: "Eine Seite hat kein Viewport-Meta-Tag",
        },
        en: {
            observation: "`{url}` has no `viewport` meta tag. A phone then shows the page as a shrunken desktop page.",
            recommendation: "Add the `viewport` meta tag with `width=device-width, initial-scale=1`.",
            title: "A page has no viewport meta tag",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default viewportMissing;
