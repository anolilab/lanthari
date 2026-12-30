import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import wordpressVersionInAssets from "@/lib/site-check/rules/technical/wordpress-version-in-assets";
import { runRules } from "@/lib/site-check/rules/run-rules";

const asset = (version: string): string => `<link rel="stylesheet" href="/wp-content/themes/x/style.css?ver=${version}">`;

describe("technical-wordpress-version-in-assets", () => {
    it("reports a pre-release version in an asset address", () => {
        const findings = runRules([wordpressVersionInAssets], scan([pageAt("/", goodHtml(asset("6.9-RC1") + asset("6.9-RC1")))]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ count: 2, url: `${ORIGIN}/`, version: "6.9-RC1" }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-wordpress-version-in-assets", state: "found" });
    });

    it("stays silent for release versions", () => {
        expect(runRules([wordpressVersionInAssets], scan([pageAt("/", goodHtml(asset("6.8.2") + asset("1.0")))]))).toStrictEqual([]);
    });

    it("reports not applicable when the site is not WordPress", () => {
        expect(runRules([wordpressVersionInAssets], scan([pageAt("/", goodHtml())])).map((finding) => finding.state)).toStrictEqual(["not-applicable"]);
    });

    it("reports not tested, never not applicable, when the start page did not load or was cut off", () => {
        expect(
            runRules([wordpressVersionInAssets], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] })).map(
                (finding) => finding.state,
            ),
        ).toStrictEqual(["not-tested"]);
        expect(runRules([wordpressVersionInAssets], scan([pageAt("/", "<p>x</p>", { truncated: true })])).map((finding) => finding.state)).toStrictEqual([
            "not-tested",
        ]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(wordpressVersionInAssets, [{ count: 2, url: `${ORIGIN}/`, version: "6.9-RC1" }])).toStrictEqual([]);
    });
});
