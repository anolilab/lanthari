import type { HttpScan } from "@/lib/site-check/http-types";
import { alternatesOf } from "@/lib/site-check/scan/hreflang";
import { checkPages, exactUrlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Language alternatives: a page names other language versions but not itself. One result for each page. */

const GUIDANCE_URL = "https://developers.google.com/search/docs/specialty/international/localized-versions";

const hreflangNoSelf: RuleDefinition<HttpScan> = {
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
            const alternates = alternatesOf(scan, page);
            const own = new Set([exactUrlKey(page.finalUrl), exactUrlKey(page.url)]);

            return alternates.length === 0 || alternates.some((alternate) => own.has(alternate.key))
                ? undefined
                : { count: alternates.length, url: page.finalUrl };
        }),
    fix: {
        change: {
            de: "Jede Sprachfassung muss in ihren `hreflang`-Angaben auch sich selbst nennen. Auf allen Fassungen dieselbe vollständige Liste ausgeben, einschließlich der eigenen Adresse.",
            en: "Every language version must also name itself in its `hreflang` annotations. Output the same complete list on all versions, including the page's own address.",
        },
        location: "html",
        verify: {
            de: "Die `hreflang`-Angaben im Quelltext der Seite enthalten auch die Adresse der Seite selbst.",
            en: "The `hreflang` annotations in the page source also contain the page's own address.",
        },
    },
    group: "seo",
    id: "seo-hreflang-no-self",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Seite `{url}` nennt {count} andere Sprachfassungen (`hreflang`), aber nicht sich selbst.",
            recommendation: "Auch die eigene Adresse mit ihrem Sprachcode in die `hreflang`-Angaben aufnehmen.",
            title: "Eine Seite nennt sich in den Sprachangaben nicht selbst",
        },
        en: {
            observation: "The page `{url}` names {count} other language versions (`hreflang`), but not itself.",
            recommendation: "Add the page's own address with its language code to the `hreflang` annotations.",
            title: "A page does not name itself in its language annotations",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-hreflang",
};

export default hreflangNoSelf;
