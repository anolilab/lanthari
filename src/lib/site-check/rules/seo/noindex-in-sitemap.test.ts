import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import noindexInSitemap from "@/lib/site-check/rules/seo/noindex-in-sitemap";
import { runRules } from "@/lib/site-check/rules/run-rules";

const noindex = '<meta name="robots" content="noindex, follow">';

describe("seo-noindex-in-sitemap", () => {
    it("reports a noindex page that the sitemap lists, from the meta tag and from the header", () => {
        const findings = runRules(
            [noindexInSitemap],
            scan([pageAt("/", goodHtml(noindex)), pageAt("/a", goodHtml(), { headers: { "content-type": "text/html", "x-robots-tag": "noindex" } })], {
                sitemapUrls: [`${ORIGIN}/`, `${ORIGIN}/a/`],
            }),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-noindex-in-sitemap", severity: "medium", state: "found", stepKey: "seo-sitemap" });
    });

    it("stays silent for a noindex page that the sitemap does not list and for a listed page that is indexable", () => {
        expect(runRules([noindexInSitemap], scan([pageAt("/", goodHtml(noindex)), pageAt("/a", goodHtml())], { sitemapUrls: [`${ORIGIN}/a`] }))).toStrictEqual(
            [],
        );
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(noindexInSitemap, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
