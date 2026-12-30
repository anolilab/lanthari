import type { HttpScan } from "@/lib/site-check/http-types";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/** T02, first part: the HTML of the start page is large. The limit is a convention and the size is shown as a value. */

/** The size in kilobytes above which an HTML document is unusually large. */
const LIMIT_KB = 500;
const BYTES_PER_KB = 1024;

const htmlWeight: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Customary size of an HTML document, shown as a measured value",
            referenceDe: "Übliche Größe eines HTML-Dokuments, als Messwert angegeben",
        },
    ],
    evaluate: (scan) =>
        withStartPage(scan, (start) => {
            const sizeKb = Math.ceil(new TextEncoder().encode(start.body).length / BYTES_PER_KB);

            return sizeKb > LIMIT_KB ? [{ state: "found", values: { limit: LIMIT_KB, sizeKb, url: start.finalUrl } }] : [];
        }),
    fix: {
        change: {
            de: "Im HTML der Startseite eingebettete Skripte, Stile oder Bilddaten (etwa `data:`-Adressen) in eigene Dateien auslagern, die der Browser zwischenspeichern kann.",
            en: "In the HTML of the start page, move embedded scripts, styles or image data (such as `data:` addresses) into separate files the browser can cache.",
        },
        location: "html",
        verify: {
            de: "Der Quelltext der Startseite ist kleiner als 500 KB, und die ausgelagerten Dateien werden per `<script src>`, `<link rel=stylesheet>` oder `<img src>` eingebunden.",
            en: 'The source of the start page is smaller than 500 KB and the moved files are referenced through `<script src>`, `<link rel="stylesheet">` or `<img src>`.',
        },
    },
    group: "technical",
    id: "technical-html-weight",
    kind: "measured",
    messages: {
        de: {
            observation: "Das HTML der Startseite `{url}` umfasst {sizeKb} KB. Als Konvention gelten bis zu {limit} KB als üblich.",
            recommendation:
                "Prüfen, welche Teile das HTML aufblähen, etwa eingebettete Skripte, Stile oder Bilddaten, und sie in eigene, zwischengespeicherte Dateien auslagern.",
            title: "Das HTML der Startseite ist groß",
        },
        en: {
            observation: "The HTML of the start page `{url}` is {sizeKb} KB. Up to {limit} KB is customary by convention.",
            recommendation:
                "Find out what bloats the HTML, such as embedded scripts, styles or image data, and move it into separate files that can be cached.",
            title: "The HTML of the start page is large",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default htmlWeight;
