import type { HttpScan } from "@/lib/site-check/http-types";
import { collapse, metaContent } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE04, second part: a meta description is longer than the customary length. The length is a convention, not a rule. */

/** The length in characters up to which a description customarily fits into a search result. */
const CUSTOMARY_LENGTH = 160;

const metaDescriptionLong: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Customary length of a meta description, no fixed limit from the search engines",
            referenceDe: "Übliche Länge einer Meta-Beschreibung, die Suchmaschinen nennen keine feste Grenze",
        },
    ],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const { length } = collapse(metaContent(parsed, "description") ?? "");

            return length > CUSTOMARY_LENGTH ? { length, limit: CUSTOMARY_LENGTH, url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "Im Meta-Tag `description` im `<head>` den Text kürzen und die wichtigste Aussage an den Anfang stellen.",
            en: "In the `description` meta tag in the `<head>`, shorten the text and put the main point first.",
        },
        location: "html",
        verify: {
            de: "Der `content` des Meta-Tags `description` im Quelltext der Seite ist höchstens etwa 160 Zeichen lang.",
            en: "The `content` of the `description` meta tag in the page source is at most about 160 characters long.",
        },
    },
    group: "seo",
    id: "seo-meta-description-long",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Meta-Beschreibung von `{url}` hat {length} Zeichen. Als Konvention gelten etwa {limit} Zeichen. Eine feste Grenze nennen Suchmaschinen nicht.",
            recommendation:
                "Die Beschreibung kürzen und die wichtigste Aussage an den Anfang stellen, denn lange Beschreibungen können in Suchergebnissen abgeschnitten werden.",
            title: "Eine Meta-Beschreibung ist ungewöhnlich lang",
        },
        en: {
            observation:
                "The meta description of `{url}` has {length} characters. About {limit} characters is the convention. Search engines name no fixed limit.",
            recommendation: "Shorten the description and put the main point first, because long descriptions can be cut off in search results.",
            title: "A meta description is unusually long",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default metaDescriptionLong;
