import type { HttpScan } from "@/lib/site-check/http-types";
import { alternatesOf, namedPages } from "@/lib/site-check/scan/hreflang";
import type { AcrossResult } from "@/lib/site-check/scan/scan";
import { checkAcrossPages, exactUrlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Language alternatives: page A names page B and B does not name A. Only pages that were read can be judged, so the result
 * names the pages it compared and the service withholds "fixed" until A and each of them were read again. A page that was not
 * read in this check is not named at all: nothing is known about whether it names A.
 */

const MAX_COMPARED = 20;
const GUIDANCE_URL = "https://developers.google.com/search/docs/specialty/international/localized-versions";

const hreflangNoReturn: RuleDefinition<HttpScan> = {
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
        checkAcrossPages(scan, (pages) => {
            const byKey = new Map(
                pages.flatMap(({ page }) =>
                    [exactUrlKey(page.finalUrl), exactUrlKey(page.url)].flatMap((key) => (key === undefined ? [] : [[key, page] as const])),
                ),
            );

            // What each page names, once: the check compares every page with the pages it names.
            const named = new Map(pages.map(({ page }) => [page, new Set(alternatesOf(scan, page).map((alternate) => alternate.key))]));

            return pages.flatMap(({ page }): AcrossResult[] => {
                const key = exactUrlKey(page.finalUrl);
                const withoutReturn = new Map(
                    alternatesOf(scan, page).flatMap((alternate) => {
                        const target = byKey.get(alternate.key);

                        if (target === undefined || alternate.key === key || exactUrlKey(target.finalUrl) === key) {
                            return [];
                        }

                        const back = named.get(target);
                        const isReturns = back !== undefined && ((key !== undefined && back.has(key)) || back.has(exactUrlKey(page.url) ?? ""));

                        return isReturns ? [] : [[target.finalUrl, target] as const];
                    }),
                );
                // eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator helpers
                const urls = [...withoutReturn.keys()];

                return urls.length === 0
                    ? []
                    : [
                          {
                              comparedWith: urls.slice(0, MAX_COMPARED),
                              page: page.finalUrl,
                              values: { count: urls.length, others: namedPages(urls), url: page.finalUrl },
                          },
                      ];
            });
        }),
    fix: {
        change: {
            de: "Auf jeder genannten Sprachfassung die Rückverweise ergänzen: Nennt Seite A die Seite B, muss B auch A nennen. Am einfachsten gibt jede Fassung dieselbe vollständige Liste aus, einschließlich sich selbst.",
            en: "Add the return links on every named language version: if page A names page B, B must also name A. The simplest way is for every version to output the same complete list, including itself.",
        },
        examples: [
            {
                code: '<link rel="alternate" hreflang="de" href="https://example.com/de/">\n<link rel="alternate" hreflang="en" href="https://example.com/en/">',
                language: "html",
                note: { de: "Dieselben zwei Zeilen stehen im `<head>` beider Seiten.", en: "The same two lines are in the `<head>` of both pages." },
            },
        ],
        location: "html",
        verify: {
            de: "Im Quelltext jeder genannten Sprachfassung steht auch die Adresse der Seite, die auf sie verweist.",
            en: "The source of every named language version also names the page that points to it.",
        },
    },
    group: "seo",
    id: "seo-hreflang-no-return",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Seite `{url}` nennt Sprachfassungen (`hreflang`), die nicht auf sie zurückverweisen ({count}): {others}.",
            recommendation: "Auf den genannten Seiten den Rückverweis ergänzen. Ohne ihn ignoriert Google die Angaben beider Seiten.",
            title: "Eine Sprachfassung verweist nicht zurück",
        },
        en: {
            observation: "The page `{url}` names language versions (`hreflang`) that do not link back to it ({count}): {others}.",
            recommendation: "Add the return link on the named pages. Without it Google ignores the annotations of both pages.",
            title: "A language version does not link back",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-hreflang",
};

export default hreflangNoReturn;
