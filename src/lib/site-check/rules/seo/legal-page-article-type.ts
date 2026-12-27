import type { HttpScan } from "@/lib/site-check/http-types";
import { jsonLdTypes } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE09, second part: a legal page (imprint, privacy policy, terms) is typed as an article in its structured data. Heuristic. */

const LEGAL_SLUGS = new Set(["agb", "datenschutz", "impressum", "imprint", "legal-notice", "privacy", "privacy-policy", "terms", "widerruf"]);
const ARTICLE_TYPES = new Set(["Article", "BlogPosting", "NewsArticle"]);

const isLegalPath = (url: string): boolean => {
    const segments = new URL(url).pathname.toLowerCase().split("/");

    return segments.some((segment) => LEGAL_SLUGS.has(segment));
};

const legalPageArticleType: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "guidance", reference: "Structured data documentation on article types", referenceDe: "Dokumentation zu strukturierten Daten für Artikel" },
    ],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const type = jsonLdTypes(parsed).find((entry) => ARTICLE_TYPES.has(entry));

            return type !== undefined && isLegalPath(page.finalUrl) ? { type, url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "In den strukturierten Daten (JSON-LD im `<head>` oder Seitenkörper) der Rechtsseite den Typ `Article` entfernen oder durch `WebPage` ersetzen.",
            en: "In the structured data (JSON-LD in the `<head>` or page body) of the legal page, remove the `Article` type or replace it with `WebPage`.",
        },
        location: "html",
        verify: {
            de: "Der JSON-LD-Block der Rechtsseite hat nicht mehr den Typ `Article` (oder `NewsArticle`, `BlogPosting`).",
            en: "The JSON-LD block of the legal page no longer has the type `Article` (or `NewsArticle`, `BlogPosting`).",
        },
    },
    group: "seo",
    id: "seo-legal-page-article-type",
    kind: "heuristic",
    messages: {
        de: {
            observation: "`{url}` sieht nach einer Rechtsseite aus und ist in den strukturierten Daten als `{type}` ausgezeichnet.",
            recommendation: "Den Typ `Article` für Rechtsseiten entfernen oder durch `WebPage` ersetzen. Die Prüfung erkennt Rechtsseiten nur am Pfad.",
            title: "Eine Rechtsseite ist als Artikel ausgezeichnet",
        },
        en: {
            observation: "`{url}` looks like a legal page and is marked up as `{type}` in its structured data.",
            recommendation:
                "Remove the `Article` type from legal pages or replace it with `WebPage`. The check infers that the page is a legal page from its path only.",
            title: "A legal page is marked up as an article",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default legalPageArticleType;
