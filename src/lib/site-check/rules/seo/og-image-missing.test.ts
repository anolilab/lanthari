import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import ogImageMissing from "@/lib/site-check/rules/seo/og-image-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-og-image-missing", () => {
    it("reports twitter:card or og:title without og:image", () => {
        const findings = runRules(
            [ogImageMissing],
            scan([pageAt("/", '<meta name="twitter:card" content="summary">'), pageAt("/a", '<meta property="og:title" content="A">')]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-og-image-missing", state: "found" });
    });

    it("stays silent with og:image, and for a page that sets no sharing details at all", () => {
        expect(runRules([ogImageMissing], scan([pageAt("/", goodHtml()), pageAt("/a", "<p>x</p>")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(ogImageMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
