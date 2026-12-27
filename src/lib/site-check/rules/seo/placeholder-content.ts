import type { HttpScan } from "@/lib/site-check/http-types";
import { isNoindex, metaContent } from "@/lib/site-check/scan/html";
import type { AcrossResult, JudgedPage } from "@/lib/site-check/scan/scan";
import { checkAcrossPages, urlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * SE03: default or placeholder content that search engines may index. Heuristic: it looks for known default paths and
 * known placeholder phrases and cannot tell a left-over default from a page that uses the words on purpose.
 */

/** Last path segments that content management systems create for their example content. */
const DEFAULT_PATHS = new Set(["beispiel-seite", "hallo-welt", "hello-world", "sample-page"]);
/** Phrases in the visible text. */
const TEXT_MARKERS = ["Lorem ipsum", "Suggested text"];
/** Phrases in the title or the meta description. */
const HEAD_MARKERS = ["Beispiel-Seite", "Hallo Welt!", "Hello world!", "Sample Page", "Welcome to WordPress", "Willkommen bei WordPress"];

const hasText = (text: string, phrase: string): boolean => text.toLowerCase().includes(phrase.toLowerCase());

const defaultPathMarker = (url: string): string[] => {
    const segments = URL.canParse(url) ? new URL(url).pathname.split("/").filter((segment) => segment !== "") : [];
    const last = (segments.at(-1) ?? "").toLowerCase();

    return DEFAULT_PATHS.has(last) ? [`/${last}/`] : [];
};

const pageMarkers = ({ page, parsed }: JudgedPage): string[] => {
    if (isNoindex(page, parsed)) {
        return [];
    }

    const head = `${parsed.title ?? ""} ${metaContent(parsed, "description") ?? ""}`;

    return [
        ...defaultPathMarker(page.finalUrl),
        ...TEXT_MARKERS.filter((phrase) => hasText(parsed.text, phrase)),
        ...HEAD_MARKERS.filter((phrase) => hasText(head, phrase)),
    ];
};

const placeholderContent: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Default paths and placeholder phrases of content management systems",
            referenceDe: "Standardpfade und Platzhaltertexte von Content-Management-Systemen",
        },
    ],
    evaluate: (scan) =>
        checkAcrossPages(scan, (pages) => {
            const entries = [
                ...(scan.sitemapUrls ?? []).map((url) => {
                    return { markers: defaultPathMarker(url), url };
                }),
                ...pages.map((judged) => {
                    return { markers: pageMarkers(judged), url: judged.page.finalUrl };
                }),
            ];
            const found: Record<string, { markers: string[]; url: string }> = {};

            for (const entry of entries) {
                const key = urlKey(entry.url) ?? entry.url;

                found[key] = { markers: [...(found[key]?.markers ?? []), ...entry.markers], url: entry.url };
            }

            // An address the sitemap lists with a default path is found without reading the page. Any other result comes from a page that was read.
            const listed = new Set((scan.sitemapUrls ?? []).filter((url) => defaultPathMarker(url).length > 0).map((url) => urlKey(url) ?? url));

            return Object.values(found)
                .filter((entry) => entry.markers.length > 0)
                .map((entry): AcrossResult => {
                    const values = { markers: entry.markers.filter((marker, index) => entry.markers.indexOf(marker) === index).join(", "), url: entry.url };

                    return listed.has(urlKey(entry.url) ?? entry.url) ? { values } : { page: entry.url, values };
                });
        }),
    fix: {
        change: {
            de: "Die Test- oder Standardseite löschen oder mit echtem Inhalt füllen. Soll sie bleiben, per `noindex` im `<head>` aus dem Index nehmen und aus der Sitemap entfernen.",
            en: "Delete the test or default page or fill it with real content. If it has to stay, take it out of the index with `noindex` in the `<head>` and remove it from the sitemap.",
        },
        examples: [{ code: '<meta name="robots" content="noindex">', language: "html" }],
        location: "content",
        verify: {
            de: "Die Adresse liefert Status 404 oder 410, echten Inhalt, oder ein `noindex` im Quelltext, und steht nicht in der Datei `sitemap.xml`.",
            en: "The address returns status 404 or 410, real content, or a `noindex` in the source, and is not in the `sitemap.xml` file.",
        },
    },
    group: "seo",
    id: "seo-placeholder-content",
    kind: "heuristic",
    messages: {
        de: {
            observation: "`{url}` enthält vermutlich Standard- oder Platzhalterinhalt ({markers}) und kann von Suchmaschinen aufgenommen werden.",
            recommendation: "Die Seite löschen, mit echtem Inhalt füllen oder per `noindex` aus dem Index nehmen und aus der Sitemap entfernen.",
            title: "Test- oder Standardseiten sind für Suchmaschinen sichtbar",
        },
        en: {
            observation: "`{url}` probably contains default or placeholder content ({markers}) and can be picked up by search engines.",
            recommendation: "Delete the page, fill it with real content, or take it out of the index with `noindex` and remove it from the sitemap.",
            title: "Test or default pages are visible to search engines",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-default-content",
};

export default placeholderContent;
