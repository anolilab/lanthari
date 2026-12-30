import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import canonicalEverywhere from "@/lib/site-check/rules/seo/canonical-everywhere";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-canonical-everywhere", () => {
    it("reports ok when every page names a canonical address", () => {
        const findings = runRules([canonicalEverywhere], scan([pageAt("/", goodHtml()), pageAt("/a", goodHtml())]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "seo-canonical-everywhere", severity: "ok", state: "ok", values: { count: 2 } });
    });

    it("stays silent when one page has none, when a page was cut off and when a request is missing", () => {
        expect(runRules([canonicalEverywhere], scan([pageAt("/", goodHtml()), pageAt("/a", "<p>x</p>")]))).toStrictEqual([]);
        expect(runRules([canonicalEverywhere], scan([pageAt("/", goodHtml(), { truncated: true })]))).toStrictEqual([]);
        expect(
            runRules(
                [canonicalEverywhere],
                scan([pageAt("/", goodHtml())], { incomplete: [{ reason: "deadline", role: "navigation", url: "https://example.test/a" }] }),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(canonicalEverywhere, [{ count: 3 }])).toStrictEqual([]);
    });
});
