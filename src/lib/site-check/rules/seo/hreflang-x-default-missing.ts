import type { HttpScan } from "@/lib/site-check/http-types";
import { alternatesOf, isXDefault, languageOf } from "@/lib/site-check/scan/hreflang";
import { checkAcrossPages, isFixedPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Language alternatives: the pages name several languages and none names `x-default`. A question for the owner, not a defect:
 * whether a fallback is wanted is a decision. Judged on the pages every check reads, so the answer does not change with the
 * pages a check picked.
 */

const GUIDANCE_URL = "https://developers.google.com/search/docs/specialty/international/localized-versions";

const hreflangXDefaultMissing: RuleDefinition<HttpScan> = {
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
        checkAcrossPages(scan, (read) => {
            const annotated = read
                .filter(({ page }) => isFixedPage(page))
                .map(({ page }) => {
                    return { alternates: alternatesOf(scan, page), url: page.finalUrl };
                })
                .filter(({ alternates }) => new Set(alternates.map(({ code }) => languageOf(code)).filter((language) => language !== "")).size > 1);

            return annotated.length === 0 || annotated.some(({ alternates }) => alternates.some(({ code }) => isXDefault(code)))
                ? []
                : [{ values: { count: annotated.length, url: annotated[0]?.url ?? "" } }];
        }).map((result) => (result.state === "found" ? { ...result, state: "owner-question" as const } : result)),
    fix: {
        change: {
            de: "Entscheiden, welche Seite Besuchern gezeigt wird, deren Sprache keine Fassung trifft, und sie in den `hreflang`-Angaben aller Fassungen als `x-default` nennen. Das ist oft die Sprachauswahl oder die Fassung in der Hauptsprache.",
            en: "Decide which page visitors see whose language no version matches, and name it as `x-default` in the `hreflang` annotations of all versions. This is often the language selector or the version in the main language.",
        },
        examples: [{ code: '<link rel="alternate" hreflang="x-default" href="https://example.com/">', language: "html" }],
        location: "html",
        verify: {
            de: "Die `hreflang`-Angaben aller Sprachfassungen enthalten einen Eintrag `x-default`.",
            en: "The `hreflang` annotations of all language versions contain an `x-default` entry.",
        },
    },
    group: "seo",
    id: "seo-hreflang-x-default-missing",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Die Seiten nennen mehrere Sprachfassungen (`hreflang`), zum Beispiel {count} Seiten ab {url}, aber keine Angabe `x-default` für Besucher, deren Sprache keine Fassung trifft.",
            recommendation:
                "Klären, welche Seite Besucher mit einer nicht vorhandenen Sprache sehen sollen, und sie als `x-default` nennen. Google verlangt die Angabe nicht.",
            title: "Frage zur Standardfassung der Sprachangaben",
        },
        en: {
            observation:
                "The pages name several language versions (`hreflang`), for example {count} pages from {url}, but no `x-default` entry for visitors whose language no version matches.",
            recommendation:
                "Decide which page visitors with a language that has no version should see, and name it as `x-default`. Google does not require it.",
            title: "Question about the default language version",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-hreflang",
};

export default hreflangXDefaultMissing;
