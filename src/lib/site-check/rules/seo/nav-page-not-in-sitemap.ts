import type { HttpScan } from "@/lib/site-check/http-types";
import { incompleteFor, notTestedResult, pagesWithRole, sitemapCoverage, urlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * SE02: a page that answers and is linked in the navigation is in no sitemap. A sitemap read only in part (the file or
 * URL cap) cannot prove a page absent, so then the absent pages are reported as not tested.
 */

const navPageNotInSitemap: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Sitemaps documentation", referenceDe: "Dokumentation zu Sitemaps" }],
    evaluate: (scan) => {
        const missed = incompleteFor(scan, ["sitemap"]);

        if (missed.length > 0) {
            return [
                notTestedResult(
                    missed.map((entry) => entry.url),
                    missed[0]?.reason ?? "unknown",
                ),
            ];
        }

        if (!sitemapCoverage(scan).hasUrls) {
            return [{ state: "not-applicable", values: { count: 0, reason: "no-sitemap", url: "" } }];
        }

        const listed = new Set((scan.sitemapUrls ?? []).map((url) => urlKey(url)));
        const absent = pagesWithRole(scan, "navigation").filter(
            (page) => page.status === 200 && !listed.has(urlKey(page.url)) && !listed.has(urlKey(page.finalUrl)),
        );

        if (scan.sitemapTruncated === true && absent.length > 0) {
            return [
                notTestedResult(
                    absent.map((page) => page.finalUrl),
                    "sitemap-cap",
                ),
            ];
        }

        return absent.map((page): RuleResult => {
            return { state: "found", values: { url: page.finalUrl } };
        });
    },
    fix: {
        change: {
            de: "Die Seite in die Sitemap aufnehmen, falls sie in Suchergebnissen erscheinen soll, und die Sitemap beim Erzeugen so konfigurieren, dass sie auch die Seiten der Navigation enthält.",
            en: "Add the page to the sitemap if it should appear in search results, and configure the sitemap generation so it includes the pages of the navigation too.",
        },
        examples: [{ code: "<url><loc>https://example.com/seite</loc></url>", language: "xml" }],
        location: "server",
        verify: {
            de: "Die Datei `sitemap.xml` enthält die Adresse der Seite in einem `<loc>`-Element.",
            en: "The `sitemap.xml` file contains the page's address in a `<loc>` element.",
        },
    },
    group: "seo",
    id: "seo-nav-page-not-in-sitemap",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` ist in der Navigation verlinkt und antwortet, steht aber in keiner Sitemap.",
            recommendation: "Die Seite in die Sitemap aufnehmen, falls sie in Suchergebnissen erscheinen soll.",
            title: "Eine Seite aus der Navigation fehlt in der Sitemap",
        },
        en: {
            observation: "`{url}` is linked in the navigation and answers, but is in no sitemap.",
            recommendation: "Add the page to the sitemap if it should appear in search results.",
            title: "A page from the navigation is missing from the sitemap",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-sitemap",
};

export default navPageNotInSitemap;
