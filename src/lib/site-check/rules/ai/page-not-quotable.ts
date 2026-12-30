import type { HttpScan } from "@/lib/site-check/http-types";
import { GOOGLE_GEN_AI_CONTROLS, GOOGLE_ROBOTS_META } from "@/lib/site-check/rules/ai/sources";
import { isHtml, isNoindexForGoogle, isNosnippet, parsedBody } from "@/lib/site-check/scan/html";
import { urlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The start page asks, in a robots meta tag or an `X-Robots-Tag` header, to stay out of the index (`noindex`), or it or a page of the navigation asks to show no snippet (`nosnippet`, `max-snippet:0`).
 * A `noindex` on a page of the navigation is not reported: sign-in, account, cart and search pages carry it on purpose, and nothing tells them reliably from the others.
 * Google's page on its controls for generative AI says that `noindex` keeps a page out of its search including AI Overviews and AI Mode, and that `nosnippet` and `max-snippet` can keep the
 * content from being a direct input for them. Whether the owner means that is the owner's call, so the finding says what the page declares and not that it is wrong.
 *
 * Who speaks when a page is also in the sitemap: `seo-noindex-in-sitemap` keeps speaking for a `noindex` page the sitemap lists, because that is a contradiction in itself and it runs in the free
 * check too, so this rule skips that case and speaks for a `noindex` page the sitemap does not list. `nosnippet` is nobody else's and is judged here whatever the sitemap says. Legal pages are
 * left out (`role: legal`): a privacy policy asking to stay out of the index is usual. The start page is `medium`, a page of the navigation `low`. Pages that could not be read are the
 * business of the rules that read them, not this one's.
 */

const ROLES = new Set(["navigation", "start"]);

const pageNotQuotable: RuleDefinition<HttpScan> = {
    basis: [GOOGLE_GEN_AI_CONTROLS, GOOGLE_ROBOTS_META],
    evaluate: (scan): RuleResult[] => {
        const listed = new Set((scan.sitemapUrls ?? []).map((url) => urlKey(url)));
        // A page the check also read as a legal page is a legal page, whichever way it was found.
        const legal = new Set(scan.pages.filter((page) => page.role === "legal").flatMap((page) => [urlKey(page.url), urlKey(page.finalUrl)]));

        return scan.pages.flatMap((page): RuleResult[] => {
            if (
                !ROLES.has(page.role ?? "") ||
                page.status !== 200 ||
                !isHtml(page) ||
                page.truncated === true ||
                legal.has(urlKey(page.url)) ||
                legal.has(urlKey(page.finalUrl))
            ) {
                return [];
            }

            const parsed = parsedBody(page);
            const isListed = listed.has(urlKey(page.url)) || listed.has(urlKey(page.finalUrl));
            const directive =
                page.role === "start" && isNoindexForGoogle(page, parsed) && !isListed ? "noindex" : isNosnippet(page, parsed) ? "nosnippet" : undefined;

            return directive === undefined
                ? []
                : [{ page: page.finalUrl, severity: page.role === "start" ? "medium" : "low", state: "found", values: { directive, url: page.finalUrl } }];
        });
    },
    fix: {
        change: {
            de: "Prüfen, ob die Seite für Suche und KI-Antworten gedacht ist. Wenn ja, `noindex` und `nosnippet` (und `max-snippet:0`) aus dem Meta-Tag `robots` und dem Header `X-Robots-Tag` der Seite entfernen. Wenn nein, ist nichts zu ändern.",
            en: "Check whether the page is meant for search and AI answers. If so, remove `noindex` and `nosnippet` (and `max-snippet:0`) from the `robots` meta tag and the `X-Robots-Tag` header of the page. If not, there is nothing to change.",
        },
        examples: [{ code: '<meta name="robots" content="index, follow">', language: "html" }],
        location: "html",
        verify: {
            de: "Weder der Quelltext noch die Antwort-Header der Seite enthalten `noindex`, `nosnippet` oder `max-snippet:0`.",
            en: "Neither the source nor the response headers of the page contain `noindex`, `nosnippet` or `max-snippet:0`.",
        },
    },
    group: "ai",
    id: "ai-page-not-quotable",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seite `{url}` trägt die Angabe `{directive}`. Nach Googles Dokumentation hält `noindex` eine Seite auch aus den KI-Funktionen der Suche heraus (AI Overviews, AI Mode), und `nosnippet` und `max-snippet` können verhindern, dass ihr Inhalt direkt in diese einfließt. Ob das gewollt ist, entscheidet die Inhaberin oder der Inhaber der Website.",
            recommendation: "Prüfen, ob die Seite in der Suche und in KI-Antworten erscheinen soll. Wenn ja, die Angabe entfernen. Wenn nein, nichts ändern.",
            title: "Eine Seite verbietet Textauszüge oder die Aufnahme in den Index",
        },
        en: {
            observation:
                "The page `{url}` carries `{directive}`. By Google's documentation `noindex` keeps a page out of the AI features of its search too (AI Overviews, AI Mode), and `nosnippet` and `max-snippet` can keep its content from being a direct input for them. Whether that is wanted is for the owner of the site to decide.",
            recommendation: "Check whether the page should appear in search and in AI answers. If so, remove the statement. If not, change nothing.",
            title: "A page forbids text snippets or inclusion in the index",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "ai-readable",
};

export default pageNotQuotable;
