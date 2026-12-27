import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import canonicalMissing from "@/lib/site-check/rules/seo/canonical-missing";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-canonical-missing", () => {
    it("reports a page without a canonical link and one with an empty href", () => {
        const findings = runRules([canonicalMissing], scan([pageAt("/", "<title>x</title>"), pageAt("/a", '<link rel="canonical" href="">')]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-canonical-missing", state: "found", stepKey: "technical-basics" });
    });

    it("stays silent for a page with a canonical link", () => {
        expect(runRules([canonicalMissing], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(canonicalMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
