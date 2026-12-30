import type { HttpScan } from "@/lib/site-check/http-types";
import { pagesWithRole, sitemapGap } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE01: a sitemap URL answers 404, 410 or with a redirect. The status comes from a request that follows no redirect. */

const isBroken = (status: number): boolean => status === 404 || status === 410 || (status >= 300 && status < 400);

const sitemapBrokenUrls: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Sitemaps documentation", referenceDe: "Dokumentation zu Sitemaps" }],
    evaluate: (scan) => {
        const found = pagesWithRole(scan, "sitemap-url")
            .filter((page) => isBroken(page.status))
            .map((page) => {
                return { state: "found" as const, values: { status: page.status, url: page.url } };
            });
        const gap = sitemapGap(scan);

        return gap ? [...found, gap] : found;
    },
    fix: {
        change: {
            de: "Die Datei `sitemap.xml` neu erzeugen und nur Adressen aufnehmen, die mit Status 200 antworten. Gelöschte Seiten entfernen und weitergeleitete Seiten durch ihr Ziel ersetzen.",
            en: "Regenerate the `sitemap.xml` file and list only addresses that answer with status 200. Remove deleted pages and replace redirected pages with their target.",
        },
        location: "server",
        verify: {
            de: "Jede Adresse in der Datei `sitemap.xml` liefert beim Abruf (etwa mit `curl -I`) Status 200 ohne Weiterleitung.",
            en: "Every address in the `sitemap.xml` file returns status 200 without a redirect when requested (for example with `curl -I`).",
        },
    },
    group: "seo",
    id: "seo-sitemap-broken-urls",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` steht in der Sitemap und antwortet mit Status {status}.",
            recommendation:
                "Die Sitemap neu erzeugen und nur Adressen aufnehmen, die mit Status 200 antworten. Gelöschte Seiten gehören nicht hinein, weitergeleitete Seiten werden durch ihr Ziel ersetzt.",
            title: "Die Sitemap nennt Seiten, die nicht erreichbar sind oder weiterleiten",
        },
        en: {
            observation: "`{url}` is listed in the sitemap and answers with status {status}.",
            recommendation:
                "Regenerate the sitemap and list only addresses that answer with status 200. Deleted pages do not belong in it, and redirected pages are replaced by their target.",
            title: "The sitemap lists pages that are gone or redirect",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-sitemap",
};

export default sitemapBrokenUrls;
