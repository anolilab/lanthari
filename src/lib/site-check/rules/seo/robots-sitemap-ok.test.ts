import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, page, scan } from "@/lib/site-check/rules/seo/fixtures";
import robotsSitemapOk from "@/lib/site-check/rules/seo/robots-sitemap-ok";
import { runRules } from "@/lib/site-check/rules/run-rules";

const robots = (body: string, status = 200) =>
    page(body, { finalUrl: `${ORIGIN}/robots.txt`, headers: { "content-type": "text/plain" }, role: "robots", status, url: `${ORIGIN}/robots.txt` });

describe("seo-robots-sitemap-ok", () => {
    it("reports ok for a robots.txt with a sitemap line", () => {
        const findings = runRules([robotsSitemapOk], scan([robots(`User-agent: *\nDisallow:\nSitemap: ${ORIGIN}/sitemap.xml\n`)]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "seo-robots-sitemap-ok", severity: "ok", state: "ok", values: { count: 1 } });
    });

    it("counts a sitemap line with a trailing comment as the address alone, and not a commented-out line", () => {
        const withComment = runRules([robotsSitemapOk], scan([robots(`User-agent: *\nDisallow:\nSitemap: ${ORIGIN}/sitemap.xml # the main one\n`)]));

        expect(withComment).toMatchObject([{ ruleId: "seo-robots-sitemap-ok", state: "ok", values: { count: 1 } }]);
        expect(runRules([robotsSitemapOk], scan([robots(`User-agent: *\n# Sitemap: ${ORIGIN}/sitemap.xml\nDisallow:\n`)]))).toStrictEqual([]);
        expect(runRules([robotsSitemapOk], scan([robots(`Sitemap: ${ORIGIN}/sitemap.xml # a\nSitemap: ${ORIGIN}/sitemap.xml\n`)]))).toMatchObject([
            { values: { count: 1 } },
        ]);
        expect(runRules([robotsSitemapOk], scan([robots("User-agent: *\nSitemap: # to be added\n")]))).toStrictEqual([]);
    });

    it("stays silent without a sitemap line, for a missing robots.txt and for an HTML error page", () => {
        expect(runRules([robotsSitemapOk], scan([robots("User-agent: *\nDisallow:\n")]))).toStrictEqual([]);
        expect(runRules([robotsSitemapOk], scan([robots("", 404)]))).toStrictEqual([]);
        expect(runRules([robotsSitemapOk], scan([robots(`<html>Sitemap: ${ORIGIN}/sitemap.xml</html>`)]))).toStrictEqual([]);
        expect(runRules([robotsSitemapOk], scan([]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(robotsSitemapOk, [{ count: 1 }])).toStrictEqual([]);
    });
});
