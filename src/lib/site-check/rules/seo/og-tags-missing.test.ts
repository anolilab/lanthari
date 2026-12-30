import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import ogTagsMissing from "@/lib/site-check/rules/seo/og-tags-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-og-tags-missing", () => {
    it("reports a start page with no sharing details at all, and only the start page", () => {
        const findings = runRules([ogTagsMissing], scan([pageAt("/", "<p>x</p>"), pageAt("/a", "<p>y</p>")]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ url: `${ORIGIN}/` }]);
        expect(findings[0]).toMatchObject({ group: "seo", kind: "measured", ruleId: "seo-og-tags-missing", severity: "low", state: "found" });
    });

    it("leaves a start page that sets some of them to seo-og-image-missing", () => {
        for (const head of [
            '<meta property="og:title" content="A">',
            '<meta name="twitter:card" content="summary">',
            '<meta property="og:image" content="https://example.test/b.png">',
        ]) {
            expect(runRules([ogTagsMissing], scan([pageAt("/", head)]))).toStrictEqual([]);
        }
    });

    it("stays silent for a complete start page", () => {
        expect(runRules([ogTagsMissing], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("reports a start page cut at the size limit as not tested, never as missing", () => {
        const findings = runRules([ogTagsMissing], scan([pageAt("/", "<html><head>", { truncated: true })]));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("says nothing about a page it does not read: a cut or unanswered navigation page leaves a read start page's result alone", () => {
        const cut = pageAt("/a", "<html><head>", { truncated: true });
        const missed = { incomplete: [{ reason: "timeout" as const, role: "navigation" as const, url: `${ORIGIN}/b` }] };

        for (const found of [
            runRules([ogTagsMissing], scan([pageAt("/", "<p>x</p>"), cut])),
            runRules([ogTagsMissing], scan([pageAt("/", "<p>x</p>")], missed)),
        ]) {
            expect(found.map((finding) => finding.state)).toStrictEqual(["found"]);
        }

        expect(runRules([ogTagsMissing], scan([pageAt("/", goodHtml()), cut], missed))).toStrictEqual([]);
    });

    it("still reports not tested when the start page itself was not read", () => {
        expect(
            runRules([ogTagsMissing], scan([pageAt("/", "<html><head>", { truncated: true }), pageAt("/a", "<p>y</p>")])).map((finding) => finding.state),
        ).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(ogTagsMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
