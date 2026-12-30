import type { HttpScan } from "@/lib/site-check/http-types";
import { alternatesOf, isValidHreflang, plain } from "@/lib/site-check/scan/hreflang";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Language alternatives: a page names a language or region code that Google does not support. One result for each page. */

const MAX_NAMED = 3;
const GUIDANCE_URL = "https://developers.google.com/search/docs/specialty/international/localized-versions";

const hreflangInvalid: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-06",
            reference: "Search Central, localized versions of a page",
            referenceDe: "Google Search Central, lokalisierte Versionen einer Seite",
            url: GUIDANCE_URL,
        },
    ],
    evaluate: (scan) =>
        checkPages(scan, (page) => {
            const invalid = alternatesOf(scan, page).filter((alternate) => !isValidHreflang(alternate.code));

            return invalid.length === 0
                ? undefined
                : {
                      codes: plain(
                          invalid
                              .slice(0, MAX_NAMED)
                              .map((alternate) => alternate.code)
                              .join(", "),
                      ),
                      count: invalid.length,
                      url: page.finalUrl,
                  };
        }),
    fix: {
        change: {
            de: "In den `hreflang`-Angaben nur Sprachcodes nach ISO 639-1 verwenden, bei Bedarf mit Schrift (ISO 15924) und Region (ISO 3166-1 Alpha-2), etwa `de`, `de-AT` oder `zh-Hant`. Eine Region steht nie allein, und `EU`, `UN` und `UK` gelten nicht. Für alle übrigen Sprachen gibt es `x-default`.",
            en: "Use only language codes from ISO 639-1 in the `hreflang` values, with a script (ISO 15924) and a region (ISO 3166-1 alpha-2) where needed, such as `de`, `de-AT` or `zh-Hant`. A region never stands alone, and `EU`, `UN` and `UK` do not count. `x-default` covers all other languages.",
        },
        examples: [{ code: '<link rel="alternate" hreflang="en-GB" href="https://example.com/en-gb/">', language: "html" }],
        location: "html",
        verify: {
            de: "Jeder `hreflang`-Wert im Quelltext der Seite und in der Sitemap ist ein gültiger Sprachcode, mit oder ohne Region, oder `x-default`.",
            en: "Every `hreflang` value in the page source and in the sitemap is a valid language code, with or without a region, or `x-default`.",
        },
    },
    group: "seo",
    id: "seo-hreflang-invalid",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Sprachangaben (`hreflang`) auf `{url}` enthalten {count} ungültige Werte, zum Beispiel {codes}.",
            recommendation: "Gültige Sprach- und Regionscodes verwenden. Google ignoriert Angaben mit ungültigen Codes.",
            title: "Eine Seite nennt ungültige Sprachcodes",
        },
        en: {
            observation: "The language annotations (`hreflang`) on `{url}` contain {count} invalid values, for example {codes}.",
            recommendation: "Use valid language and region codes. Google ignores annotations with invalid codes.",
            title: "A page names invalid language codes",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-hreflang",
};

export default hreflangInvalid;
