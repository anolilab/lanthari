import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import legalPageArticleType from "@/lib/site-check/rules/seo/legal-page-article-type";
import { runRules } from "@/lib/site-check/rules/run-rules";

const markup = (type: string): string => `<script type="application/ld+json">{"@type":"${type}"}</script>`;

describe("seo-legal-page-article-type", () => {
    it("reports a legal page typed as an article", () => {
        const findings = runRules(
            [legalPageArticleType],
            scan([pageAt("/impressum/", goodHtml(markup("Article"))), pageAt("/de/datenschutz", goodHtml(markup("BlogPosting")))]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { type: "Article", url: `${ORIGIN}/impressum/` },
            { type: "BlogPosting", url: `${ORIGIN}/de/datenschutz` },
        ]);
        expect(findings[0]).toMatchObject({ kind: "heuristic", ruleId: "seo-legal-page-article-type", state: "found" });
    });

    it("stays silent for a legal page typed WebPage and for an article on an ordinary page", () => {
        expect(
            runRules([legalPageArticleType], scan([pageAt("/impressum", goodHtml(markup("WebPage"))), pageAt("/blog/beitrag", goodHtml(markup("Article")))])),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(legalPageArticleType, [{ type: "Article", url: `${ORIGIN}/impressum/` }])).toStrictEqual([]);
    });
});
