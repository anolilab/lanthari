import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import navPageNotInSitemap from "@/lib/site-check/rules/seo/nav-page-not-in-sitemap";
import { runRules } from "@/lib/site-check/rules/run-rules";

const pages = [pageAt("/", goodHtml()), pageAt("/kontakt", goodHtml()), pageAt("/preise/", goodHtml())];

describe("seo-nav-page-not-in-sitemap", () => {
    it("reports a navigation page that no sitemap lists", () => {
        const findings = runRules([navPageNotInSitemap], scan(pages, { sitemapUrls: [`${ORIGIN}/`, `${ORIGIN}/preise`] }));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/kontakt` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-nav-page-not-in-sitemap", severity: "low", state: "found", stepKey: "seo-sitemap" });
    });

    it("stays silent when every navigation page is listed, whatever the trailing slash or the www host", () => {
        expect(runRules([navPageNotInSitemap], scan(pages, { sitemapUrls: ["https://www.example.test/kontakt/", `${ORIGIN}/preise`] }))).toStrictEqual([]);
    });

    it("does not report a navigation page that answers 404", () => {
        expect(runRules([navPageNotInSitemap], scan([pageAt("/alt", "", { status: 404 })], { sitemapUrls: [`${ORIGIN}/`] }))).toStrictEqual([]);
    });

    it("reports not tested when the sitemap was not read completely or hit the cap", () => {
        const incomplete = runRules(
            [navPageNotInSitemap],
            scan(pages, { incomplete: [{ reason: "deadline", role: "sitemap", url: `${ORIGIN}/sitemap.xml` }] }),
        );
        const capped = runRules([navPageNotInSitemap], scan(pages, { sitemapTruncated: true, sitemapUrls: [`${ORIGIN}/`] }));

        expect(incomplete.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
        expect(capped.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("reports not applicable when the site has no sitemap", () => {
        expect(runRules([navPageNotInSitemap], scan(pages)).map((finding) => finding.state)).toStrictEqual(["not-applicable"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(navPageNotInSitemap, [{ url: `${ORIGIN}/kontakt` }])).toStrictEqual([]);
    });
});
