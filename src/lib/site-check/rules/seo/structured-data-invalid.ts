import type { HttpScan } from "@/lib/site-check/http-types";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A page's structured data cannot be read: a JSON-LD block is not valid JSON, or an entry has properties but no `@type`, so a
 * search engine cannot tell what it describes. One result for each page. Microdata is not judged for a missing type.
 */

const GUIDANCE_URL = "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data";

const structuredDataInvalid: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-06",
            reference: "Search Central, introduction to structured data",
            referenceDe: "Google Search Central, Einführung in strukturierte Daten",
            url: GUIDANCE_URL,
        },
    ],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const { invalidBlocks, untyped } = parsed.structuredData;

            return invalidBlocks + untyped === 0 ? undefined : { blocks: invalidBlocks, untyped, url: page.finalUrl };
        }),
    fix: {
        change: {
            de: "Jeden JSON-LD-Block im `<script>`-Element vom Typ `application/ld+json` als gültiges JSON schreiben und jedem Eintrag mit Eigenschaften einen `@type` geben, etwa `Organization` oder `Product`. Den Block in einem JSON-Prüfer und im Rich-Results-Test von Google öffnen.",
            en: "Write every JSON-LD block in the `<script>` element of type `application/ld+json` as valid JSON and give every entry that has properties an `@type`, such as `Organization` or `Product`. Open the block in a JSON validator and in Google's Rich Results Test.",
        },
        // eslint-disable-next-line no-secrets/no-secrets -- sample markup, not a secret
        examples: [
            { code: '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Example"}</script>', language: "html" },
        ],
        location: "html",
        verify: {
            de: "Jeder JSON-LD-Block im Quelltext der Seite ist gültiges JSON, und jeder Eintrag mit Eigenschaften hat einen `@type`.",
            en: "Every JSON-LD block in the page source is valid JSON, and every entry with properties has an `@type`.",
        },
    },
    group: "seo",
    id: "seo-structured-data-invalid",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die strukturierten Daten auf `{url}` lassen sich nicht vollständig lesen. JSON-LD-Blöcke ohne gültiges JSON: {blocks}, Einträge ohne Typ-Angabe (@type): {untyped}.",
            recommendation: "Die Blöcke als gültiges JSON schreiben und jedem Eintrag einen Typ geben. Google zeigt Rich Results nur für lesbare Daten.",
            title: "Strukturierte Daten einer Seite sind fehlerhaft",
        },
        en: {
            observation:
                "The structured data on `{url}` cannot be read in full. JSON-LD blocks without valid JSON: {blocks}, entries without a type (@type): {untyped}.",
            recommendation: "Write the blocks as valid JSON and give every entry a type. Google shows rich results only for data it can read.",
            title: "A page's structured data is faulty",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-structured-data",
};

export default structuredDataInvalid;
