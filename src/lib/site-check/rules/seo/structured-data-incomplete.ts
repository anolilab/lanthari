import type { HttpScan } from "@/lib/site-check/http-types";
import { gapsOf, gapText } from "@/lib/site-check/rules/seo/structured-data-gaps";
import { checkPages, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A page's structured data of a type Google documents lacks a required property. One result for each page, listing what is
 * missing by type. Product and Offer lose their rich result and count as medium, the other types as low, so the result of a page
 * carries the higher of the two. Recommended properties are not reported.
 */

const GUIDANCE_URL = "https://developers.google.com/search/docs/appearance/structured-data/search-gallery";

const structuredDataIncomplete: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-06",
            reference: "Search Central, structured data by feature",
            referenceDe: "Google Search Central, strukturierte Daten nach Funktion",
            url: GUIDANCE_URL,
        },
    ],
    evaluate: (scan) => {
        const start = startPage(scan);
        const results = checkPages(scan, (page, parsed) => {
            const gaps = gapsOf(parsed.structuredData, page === start);

            return gaps.length === 0
                ? undefined
                : { missing: gapText(gaps), severity: gaps.some((gap) => gap.severity === "medium") ? "medium" : "low", url: page.finalUrl };
        });

        // The severity is not a value of the message: it moves from the values to the result, where the report reads it.
        return results.map((result): RuleResult => {
            const { severity, ...values } = result.values;

            return severity === undefined ? result : { ...result, severity: severity === "medium" ? "medium" : "low", values };
        });
    },
    fix: {
        change: {
            de: "Die genannten Pflichtangaben im JSON-LD-Block oder im Microdata-Markup der Seite ergänzen. Sie müssen mit dem sichtbaren Inhalt der Seite übereinstimmen. Bei einem Produkt gehören dazu `name` und mindestens eine Angabe aus `review`, `aggregateRating` oder `offers`, beim Angebot ein `price`.",
            en: "Add the named required properties to the page's JSON-LD block or Microdata markup. They must match the page's visible content. For a product that means `name` and at least one of `review`, `aggregateRating` or `offers`, and for an offer a `price`.",
        },
        examples: [
            {
                code: '{"@context":"https://schema.org","@type":"Product","name":"Example","offers":{"@type":"Offer","price":"19.90","priceCurrency":"EUR"}}',
                language: "json",
            },
        ],
        location: "html",
        verify: {
            de: "Im Rich-Results-Test von Google meldet die Seite keine fehlenden Pflichtangaben, und der Quelltext enthält die genannten Eigenschaften.",
            en: "In Google's Rich Results Test the page reports no missing required properties, and the source contains the named properties.",
        },
    },
    group: "seo",
    id: "seo-structured-data-incomplete",
    kind: "measured",
    messages: {
        de: {
            observation: "In den strukturierten Daten auf `{url}` fehlen Pflichtangaben, die Google für den Typ nennt: {missing}.",
            recommendation: "Die fehlenden Eigenschaften ergänzen. Ohne sie zeigt Google die Seite nicht als Rich Result.",
            title: "Strukturierte Daten einer Seite sind unvollständig",
        },
        en: {
            observation: "The structured data on `{url}` lacks required properties that Google names for the type: {missing}.",
            recommendation: "Add the missing properties. Without them Google does not show the page as a rich result.",
            title: "A page's structured data is incomplete",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-structured-data",
};

export default structuredDataIncomplete;
