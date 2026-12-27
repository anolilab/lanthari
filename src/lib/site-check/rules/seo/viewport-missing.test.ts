import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import viewportMissing from "@/lib/site-check/rules/seo/viewport-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

const WITH_VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';

describe("seo-viewport-missing", () => {
    it("reports a page without a viewport meta tag and one with an empty one", () => {
        const findings = runRules([viewportMissing], scan([pageAt("/", goodHtml()), pageAt("/a", goodHtml('<meta name="viewport" content=" ">'))]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ group: "seo", kind: "measured", ruleId: "seo-viewport-missing", severity: "low", state: "found" });
    });

    it("stays silent for a page with a viewport meta tag", () => {
        expect(runRules([viewportMissing], scan([pageAt("/", goodHtml(WITH_VIEWPORT))]))).toStrictEqual([]);
    });

    it("reports a page cut at the size limit as not tested, never as missing", () => {
        const findings = runRules([viewportMissing], scan([pageAt("/", "<html><head>", { truncated: true })]));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(viewportMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
