import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import wwwVariantNoRedirect from "@/lib/site-check/rules/technical/www-variant-no-redirect";
import { runRules } from "@/lib/site-check/rules/run-rules";

const variant = (finalUrl: string, status = 200) =>
    page(goodHtml(), { finalUrl, headers: { ...HTML_HEADERS }, role: "probe", status, url: "https://www.example.test/" });

describe("technical-www-variant-no-redirect", () => {
    it("reports a www address that serves its own content next to the start page", () => {
        const findings = runRules([wwwVariantNoRedirect], scan([pageAt("/", goodHtml()), variant("https://www.example.test/")]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ other: `${ORIGIN}/`, url: "https://www.example.test/" }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-www-variant-no-redirect", state: "found" });
    });

    it("stays silent when the variant redirects to the start page's host, or does not exist", () => {
        expect(runRules([wwwVariantNoRedirect], scan([pageAt("/", goodHtml()), variant(`${ORIGIN}/`)]))).toStrictEqual([]);
        expect(runRules([wwwVariantNoRedirect], scan([pageAt("/", goodHtml()), variant("https://www.example.test/", 404)]))).toStrictEqual([]);
        expect(
            runRules(
                [wwwVariantNoRedirect],
                scan([pageAt("/", goodHtml())], { incomplete: [{ reason: "error", role: "probe", url: "https://www.example.test/" }] }),
            ),
        ).toStrictEqual([]);
    });

    it("reports not tested when the probe ran out of time", () => {
        const findings = runRules(
            [wwwVariantNoRedirect],
            scan([pageAt("/", goodHtml())], { incomplete: [{ reason: "timeout", role: "probe", url: "https://www.example.test/" }] }),
        );

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(wwwVariantNoRedirect, [{ other: `${ORIGIN}/`, url: "https://www.example.test/" }])).toStrictEqual([]);
    });
});
