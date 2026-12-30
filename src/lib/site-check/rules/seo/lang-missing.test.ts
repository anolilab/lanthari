import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import langMissing from "@/lib/site-check/rules/seo/lang-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-lang-missing", () => {
    it("reports a page whose html element has no lang attribute, or an empty one", () => {
        const findings = runRules([langMissing], scan([pageAt("/", "<html><body><p>x</p></body></html>"), pageAt("/a", '<html lang=""><body></body></html>')]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/a` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-lang-missing", state: "found" });
    });

    it("stays silent for a page with a language", () => {
        expect(runRules([langMissing], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(langMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
