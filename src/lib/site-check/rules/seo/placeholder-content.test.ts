import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import placeholderContent from "@/lib/site-check/rules/seo/placeholder-content";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-placeholder-content", () => {
    it("reports placeholder phrases, default titles and default paths in the sitemap", () => {
        const findings = runRules(
            [placeholderContent],
            scan(
                [
                    pageAt("/", goodHtml("", "<h1>Willkommen</h1><p>Lorem ipsum dolor sit amet</p>")),
                    pageAt("/a", "<title>Hello world! | Muster</title><p>x</p>"),
                    pageAt("/b", '<meta name="description" content="Welcome to WordPress. This is your first post."><p>x</p>'),
                    pageAt("/c", "<p>Suggested text: Our privacy policy</p>"),
                ],
                { sitemapUrls: [`${ORIGIN}/sample-page/`, `${ORIGIN}/echte-seite`] },
            ),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { markers: "/sample-page/", url: `${ORIGIN}/sample-page/` },
            { markers: "Lorem ipsum", url: `${ORIGIN}/` },
            { markers: "Hello world!", url: `${ORIGIN}/a` },
            { markers: "Welcome to WordPress", url: `${ORIGIN}/b` },
            { markers: "Suggested text", url: `${ORIGIN}/c` },
        ]);
        expect(findings[0]).toMatchObject({
            group: "seo",
            kind: "heuristic",
            ruleId: "seo-placeholder-content",
            severity: "medium",
            state: "found",
            stepKey: "seo-default-content",
        });
    });

    it("merges a default path and a phrase on the same page into one result", () => {
        const findings = runRules([placeholderContent], scan([pageAt("/sample-page/", "<p>Lorem ipsum</p>")], { sitemapUrls: [`${ORIGIN}/sample-page`] }));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ markers: "/sample-page/, Lorem ipsum", url: `${ORIGIN}/sample-page/` }]);
    });

    it("stays silent for real content and for pages that are set to noindex", () => {
        expect(
            runRules(
                [placeholderContent],
                scan([pageAt("/", goodHtml()), pageAt("/a", '<meta name="robots" content="noindex"><p>Lorem ipsum</p>')], {
                    sitemapUrls: [`${ORIGIN}/leistungen`],
                }),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(placeholderContent, [{ markers: "Lorem ipsum, /sample-page/", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
