import type { HttpScan } from "@/lib/site-check/http-types";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import { parsedBody } from "@/lib/site-check/scan/html";
import { hostWithoutWww, hostWithoutWwwOfUrl } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * T02, second part: the start page's HTML refers to many files on its own host (scripts, stylesheets, images, frames).
 * Counted from the HTML, not from a browser, so files that scripts load later are not counted. The limit is a convention.
 */

const LIMIT = 50;

const manyRequests: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Customary number of files a page refers to, shown as a measured value",
            referenceDe: "Übliche Zahl der Dateien, auf die eine Seite verweist, als Messwert angegeben",
        },
    ],
    evaluate: (scan) =>
        withStartPage(
            scan,
            (start) => {
                const site = hostWithoutWwwOfUrl(start.finalUrl);
                const { resources } = parsedBody(start);
                const files = new Set(
                    resources
                        .filter((resource) => URL.canParse(resource, start.finalUrl))
                        .map((resource) => new URL(resource, start.finalUrl))
                        .filter((url) => url.protocol.startsWith("http") && hostWithoutWww(url.hostname) === site)
                        .map((url) => `${url.pathname}${url.search}`),
                );

                return files.size > LIMIT ? [{ state: "found", values: { count: files.size, limit: LIMIT, url: start.finalUrl } }] : [];
            },
            { needsHtml: true },
        ),
    fix: {
        change: {
            de: "Im HTML der Startseite Skripte und Stile bündeln, nicht benötigte Dateien entfernen und Bilder außerhalb des sichtbaren Bereichs erst bei Bedarf laden, etwa mit `loading=lazy`.",
            en: 'In the HTML of the start page, bundle scripts and styles, remove files that are not needed and load images outside the visible area only when needed, for example with `loading="lazy"`.',
        },
        examples: [{ code: '<img src="/bild.jpg" alt="" width="800" height="600" loading="lazy">', language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Startseite verweist auf höchstens 50 Dateien vom eigenen Server.",
            en: "The source of the start page refers to at most 50 files on its own host.",
        },
    },
    group: "technical",
    id: "technical-many-requests",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` verweist im HTML auf {count} Dateien vom eigenen Server. Als Konvention gelten bis zu {limit} als üblich. Nachgeladene Dateien sind nicht mitgezählt.",
            recommendation: "Dateien bündeln, nicht benötigte Skripte und Stile entfernen und Bilder erst bei Bedarf laden.",
            title: "Die Startseite lädt viele Dateien",
        },
        en: {
            observation:
                "The start page `{url}` refers to {count} files on its own host in its HTML. Up to {limit} is customary by convention. Files loaded later are not counted.",
            recommendation: "Bundle files, remove scripts and styles that are not needed and load images only when needed.",
            title: "The start page loads many files",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default manyRequests;
