import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import { METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The linked document in the sample (a PDF, usually). axe checks web pages, not files, so the document is listed as not
 * tested instead of silently left out. Its reason code is `method-note`, so the report shows this rule's own text with the address.
 */

const a11yDocumentNotTested: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS],
    evaluate: (scan) =>
        scan.pages
            .filter((page) => page.role === "document")
            .map((page) => {
                return { state: "not-tested", values: { reason: METHOD_NOTE, url: page.url } };
            }),
    fix: {
        change: {
            de: "Das verlinkte Dokument von Hand prüfen, bei einer PDF-Datei auf Tags, Überschriften und Alternativtexte, und Mängel in der Quelldatei beheben, aus der sie erzeugt wird.",
            en: "Check the linked document by hand, for a PDF file its tags, headings and alternative texts, and fix defects in the source file it is produced from.",
        },
        location: "process",
        verify: {
            de: "Die Datei lässt sich mit einem Screenreader in sinnvoller Reihenfolge lesen, Überschriften und Alternativtexte sind vorhanden.",
            en: "The file can be read in a sensible order with a screen reader, and headings and alternative texts are present.",
        },
    },
    group: "accessibility",
    id: "a11y-document-not-tested",
    kind: "measured",
    messages: {
        de: {
            observation: "Das verlinkte Dokument `{url}` ist keine Webseite und wurde nicht geprüft. Für Dokumente braucht es eine eigene Prüfung.",
            recommendation: "Das Dokument von Hand prüfen, bei einer PDF-Datei zum Beispiel auf Tags, Überschriften und Alternativtexte.",
            title: "Ein verlinktes Dokument wurde nicht geprüft",
        },
        en: {
            observation: "The linked document `{url}` is not a web page and was not scanned. Documents need a check of their own.",
            recommendation: "Check the document by hand, for a PDF file for example its tags, headings and alternative texts.",
            title: "A linked document was not scanned",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yDocumentNotTested;
