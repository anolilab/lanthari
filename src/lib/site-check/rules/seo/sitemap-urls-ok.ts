import type { HttpScan } from "@/lib/site-check/http-types";
import { pagesWithRole, sitemapCoverage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The positive counterpart of SE01: every sitemap URL that was checked answers with status 200. */

const sitemapUrlsOk: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Sitemaps documentation", referenceDe: "Dokumentation zu Sitemaps" }],
    evaluate: (scan) => {
        const checked = pagesWithRole(scan, "sitemap-url");
        const { missed } = sitemapCoverage(scan);

        if (checked.length === 0 || missed.length > 0 || checked.some((page) => page.status !== 200)) {
            return [];
        }

        return [{ severity: "ok", state: "ok", values: { count: checked.length } }];
    },
    group: "seo",
    id: "seo-sitemap-urls-ok",
    kind: "measured",
    messages: {
        de: {
            observation: "Alle {count} geprüften Adressen aus der Sitemap antworten mit Status 200.",
            recommendation: "Nichts zu tun. Nach größeren Umbauten lohnt sich eine erneute Prüfung.",
            title: "Die geprüften Sitemap-Adressen sind erreichbar",
        },
        en: {
            observation: "All {count} checked addresses from the sitemap answer with status 200.",
            recommendation: "Nothing to do. Check again after larger changes to the site.",
            title: "The checked sitemap addresses are reachable",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "seo-sitemap",
};

export default sitemapUrlsOk;
