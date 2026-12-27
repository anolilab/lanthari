import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, scan, statusPage } from "@/lib/site-check/rules/seo/fixtures";
import sitemapUrlsOk from "@/lib/site-check/rules/seo/sitemap-urls-ok";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-sitemap-urls-ok", () => {
    it("reports ok when every checked sitemap URL answers 200", () => {
        const findings = runRules([sitemapUrlsOk], scan([statusPage("/a", 200), statusPage("/b", 200)], { sitemapUrls: [`${ORIGIN}/a`, `${ORIGIN}/b`] }));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "seo-sitemap-urls-ok", severity: "ok", state: "ok", values: { count: 2 } });
    });

    it("stays silent when one URL is broken, when nothing was checked and when a request is missing", () => {
        expect(runRules([sitemapUrlsOk], scan([statusPage("/a", 200), statusPage("/b", 404)]))).toStrictEqual([]);
        expect(runRules([sitemapUrlsOk], scan([]))).toStrictEqual([]);
        expect(
            runRules([sitemapUrlsOk], scan([statusPage("/a", 200)], { incomplete: [{ reason: "timeout", role: "sitemap-url", url: `${ORIGIN}/b` }] })),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(sitemapUrlsOk, [{ count: 3 }])).toStrictEqual([]);
    });
});
