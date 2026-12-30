import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import titleMissing from "@/lib/site-check/rules/seo/title-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-title-missing", () => {
    it("reports a page without a title and one with an empty title", () => {
        const findings = runRules([titleMissing], scan([pageAt("/", "<p>x</p>"), pageAt("/a", "<title> </title>")]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ group: "seo", severity: "medium", state: "found" });
    });

    it("stays silent for a page with a title", () => {
        expect(runRules([titleMissing], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(titleMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
