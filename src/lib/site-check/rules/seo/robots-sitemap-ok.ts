import type { HttpScan } from "@/lib/site-check/http-types";
import { pagesWithRole } from "@/lib/site-check/scan/scan";
import { isRobotsTxt, robotsSitemaps } from "@/lib/site-check/scan/sitemap";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: there is a valid robots.txt and it names a sitemap. */

const robotsSitemapOk: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on robots.txt and sitemaps",
            referenceDe: "Dokumentation der Suchmaschinen zu robots.txt und Sitemaps",
        },
    ],
    evaluate: (scan) => {
        const [robots] = pagesWithRole(scan, "robots");
        const named = robots && isRobotsTxt(robots) ? robotsSitemaps(robots.body) : [];

        return named.length > 0 ? [{ severity: "ok", state: "ok", values: { count: named.length } }] : [];
    },
    group: "seo",
    id: "seo-robots-sitemap-ok",
    kind: "measured",
    messages: {
        de: {
            observation: "Die robots.txt ist gültig aufgebaut und enthält mindestens eine Sitemap-Zeile.",
            recommendation: "Nichts zu tun. Die Sitemap-Zeile bei einer neuen Adresse der Sitemap anpassen.",
            title: "Die robots.txt verweist auf die Sitemap",
        },
        en: {
            observation: "The robots.txt is well formed and has at least one sitemap line.",
            recommendation: "Nothing to do. Update the sitemap line when the sitemap moves.",
            title: "The robots.txt points to the sitemap",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "seo-sitemap",
};

export default robotsSitemapOk;
