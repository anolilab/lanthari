import type { HttpScan } from "@/lib/site-check/http-types";
import { hasMetaContent } from "@/lib/site-check/scan/html";
import { checkPages, coverage, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The start page sets no details for shared links at all (no `og:title`, no `og:image`, no `twitter:card`), so a link to
 * it is shown with whatever the platform guesses. Only the start page is looked at: a site without them would otherwise get one
 * finding for every page, for what is one missing block in one template. A start page that sets some of them is the business
 * of `seo-og-image-missing`.
 */

const SHARING_KEYS = ["og:title", "og:image", "twitter:card"];

const ogTagsMissing: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Open Graph protocol", referenceDe: "Open-Graph-Protokoll" }],
    evaluate: (scan) => {
        const start = startPage(scan);
        const results = checkPages(scan, (page, parsed) =>
            page === start && !SHARING_KEYS.some((key) => hasMetaContent(parsed, key)) ? { url: page.finalUrl } : undefined,
        );

        // A page the rule does not read (another page of the sample that was cut or never answered) is no gap in what it says about the start page.
        return start !== undefined && coverage(scan).complete.includes(start) ? results.filter((result) => result.state !== "not-tested") : results;
    },
    fix: {
        change: {
            de: "Im `<head>` der Startseite die Meta-Tags `og:title`, `og:description` und `og:image` ergänzen, `og:image` mit der vollständigen Adresse eines Vorschaubilds.",
            en: "In the `<head>` of the start page, add the meta tags `og:title`, `og:description` and `og:image`, with `og:image` holding the absolute address of a preview image.",
        },
        examples: [
            {
                code: '<meta property="og:title" content="Beispiel GmbH">\n<meta property="og:description" content="Kurze Beschreibung der Seite.">\n<meta property="og:image" content="https://example.com/vorschau.jpg">',
                language: "html",
            },
        ],
        location: "html",
        verify: {
            de: "Der Quelltext der Startseite enthält `<meta property=og:title>` und `<meta property=og:image>`, und die Adresse des Bildes liefert ein Bild.",
            en: 'The source of the start page contains `<meta property="og:title">` and `<meta property="og:image">`, and the address of the image serves an image.',
        },
    },
    group: "seo",
    id: "seo-og-tags-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` setzt keine Angaben für geteilte Links (weder `og:title` noch `og:image` noch `twitter:card`).",
            recommendation: "Titel, Beschreibung und Vorschaubild über Open-Graph-Tags angeben, damit geteilte Links so erscheinen, wie die Seite es will.",
            title: "Die Startseite hat keine Open-Graph-Angaben",
        },
        en: {
            observation: "`{url}` sets no details for shared links (no `og:title`, no `og:image` and no `twitter:card`).",
            recommendation: "Give a title, description and preview image with Open Graph tags so that shared links appear the way the page wants.",
            title: "The start page has no Open Graph tags",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default ogTagsMissing;
