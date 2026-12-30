import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan, statusPage } from "@/lib/site-check/rules/seo/fixtures";
import sitemapBrokenUrls from "@/lib/site-check/rules/seo/sitemap-broken-urls";
import { runRules } from "@/lib/site-check/rules/run-rules";

const withSitemap = { sitemapUrls: [`${ORIGIN}/`, `${ORIGIN}/a`] };

describe("seo-sitemap-broken-urls", () => {
    it("reports sitemap URLs that answer 404, 410 or with a redirect", () => {
        const findings = runRules(
            [sitemapBrokenUrls],
            scan(
                [
                    pageAt("/", goodHtml()),
                    statusPage("/gone", 404),
                    statusPage("/deleted", 410),
                    statusPage("/moved", 301, { location: `${ORIGIN}/new` }),
                    statusPage("/fine", 200),
                ],
                withSitemap,
            ),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { status: 404, url: `${ORIGIN}/gone` },
            { status: 410, url: `${ORIGIN}/deleted` },
            { status: 301, url: `${ORIGIN}/moved` },
        ]);
        expect(findings[0]).toMatchObject({
            group: "seo",
            kind: "measured",
            ruleId: "seo-sitemap-broken-urls",
            severity: "medium",
            state: "found",
            stepKey: "seo-sitemap",
        });
    });

    it("stays silent when every checked URL answers 200", () => {
        expect(runRules([sitemapBrokenUrls], scan([statusPage("/a", 200), statusPage("/b", 200)], withSitemap))).toStrictEqual([]);
    });

    it("reports the check as not tested when a request did not finish", () => {
        const findings = runRules(
            [sitemapBrokenUrls],
            scan([statusPage("/a", 200)], { ...withSitemap, incomplete: [{ reason: "deadline", role: "sitemap-url", url: `${ORIGIN}/b` }] }),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ state: "not-tested", values: { count: 1, reason: "deadline", url: `${ORIGIN}/b` } });
    });

    it("reports not applicable when the site has no sitemap", () => {
        expect(runRules([sitemapBrokenUrls], scan([])).map((finding) => finding.state)).toStrictEqual(["not-applicable"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(sitemapBrokenUrls, [{ status: 404, url: `${ORIGIN}/gone` }])).toStrictEqual([]);
    });
});
