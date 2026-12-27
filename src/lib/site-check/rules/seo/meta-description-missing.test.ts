import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import metaDescriptionMissing from "@/lib/site-check/rules/seo/meta-description-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-meta-description-missing", () => {
    it("reports a page without a meta description and one with an empty one", () => {
        const findings = runRules(
            [metaDescriptionMissing],
            scan([pageAt("/", "<html><head><title>x</title></head></html>"), pageAt("/a", '<meta name="description" content="  ">')]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ group: "seo", kind: "measured", ruleId: "seo-meta-description-missing", severity: "low", state: "found" });
    });

    it("stays silent for a page with a description", () => {
        expect(runRules([metaDescriptionMissing], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("reports a page cut at the size limit as not tested, never as missing", () => {
        const findings = runRules([metaDescriptionMissing], scan([pageAt("/", "<html><head>", { truncated: true })]));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(metaDescriptionMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
