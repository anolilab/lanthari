import type { HttpScan } from "@/lib/site-check/http-types";
import { isNoindex } from "@/lib/site-check/scan/html";
import { checkAcrossPages, urlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE10, fourth part: a page asks not to be indexed (`noindex`) but the sitemap lists it. The two contradict each other. */

const noindexInSitemap: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on noindex and sitemaps",
            referenceDe: "Dokumentation der Suchmaschinen zu noindex und Sitemaps",
        },
    ],
    evaluate: (scan) =>
        checkAcrossPages(scan, (pages) => {
            const listed = new Set((scan.sitemapUrls ?? []).map((url) => urlKey(url)));

            return pages
                .filter(({ page, parsed }) => isNoindex(page, parsed) && (listed.has(urlKey(page.url)) || listed.has(urlKey(page.finalUrl))))
                .map(({ page }) => {
                    return { page: page.finalUrl, values: { url: page.finalUrl } };
                });
        }),
    fix: {
        change: {
            de: "Den Widerspruch auflösen. Entweder `noindex` im Meta-Tag `robots` oder im Header `X-Robots-Tag` der Seite entfernen, oder die Seite aus der Sitemap nehmen.",
            en: "Resolve the contradiction. Either remove `noindex` from the `robots` meta tag or the `X-Robots-Tag` header of the page, or take the page out of the sitemap.",
        },
        location: "html",
        verify: {
            de: "Die Seite trägt entweder kein `noindex` mehr (Quelltext und Antwort-Header), oder ihre Adresse steht nicht mehr in der Datei `sitemap.xml`.",
            en: "Either the page no longer carries `noindex` (source and response headers), or its address is no longer in the `sitemap.xml` file.",
        },
    },
    group: "seo",
    id: "seo-noindex-in-sitemap",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` ist mit `noindex` markiert, steht aber in der Sitemap.",
            recommendation: "Entweder `noindex` entfernen oder die Seite aus der Sitemap nehmen. Beides zugleich widerspricht sich.",
            title: "Eine Seite mit noindex steht in der Sitemap",
        },
        en: {
            observation: "`{url}` is marked `noindex` but listed in the sitemap.",
            recommendation: "Either remove `noindex` or take the page out of the sitemap. Doing both contradicts itself.",
            title: "A noindex page is listed in the sitemap",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-sitemap",
};

export default noindexInSitemap;
