import type { HttpScan } from "@/lib/site-check/http-types";
import { hasMetaContent } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE06: a page sets `twitter:card` or `og:title` but no `og:image`, so shared links have no preview image. */

const ogImageMissing: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Open Graph protocol", referenceDe: "Open-Graph-Protokoll" }],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const hasSharing = hasMetaContent(parsed, "twitter:card") || hasMetaContent(parsed, "og:title");

            return hasSharing && !hasMetaContent(parsed, "og:image") ? { url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "Im `<head>` der Seite ein Meta-Tag `og:image` mit der vollständigen Adresse eines Vorschaubilds ergänzen.",
            en: "In the `<head>` of the page, add an `og:image` meta tag with the absolute address of a preview image.",
        },
        examples: [{ code: '<meta property="og:image" content="https://example.com/vorschau.jpg">', language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Seite enthält ein `<meta property=og:image>` mit einer Adresse, die ein Bild ausliefert.",
            en: 'The page source contains a `<meta property="og:image">` whose address serves an image.',
        },
    },
    group: "seo",
    id: "seo-og-image-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` setzt Angaben für geteilte Links (`twitter:card` oder `og:title`), aber kein `og:image`.",
            recommendation: "Ein Vorschaubild über `og:image` angeben, damit geteilte Links mit Bild erscheinen.",
            title: "Geteilte Links haben kein Vorschaubild",
        },
        en: {
            observation: "`{url}` sets details for shared links (`twitter:card` or `og:title`) but no `og:image`.",
            recommendation: "Name a preview image with `og:image` so shared links appear with a picture.",
            title: "Shared links have no preview image",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default ogImageMissing;
