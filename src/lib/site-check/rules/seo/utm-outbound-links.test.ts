import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import utmOutboundLinks from "@/lib/site-check/rules/seo/utm-outbound-links";
import { runRules } from "@/lib/site-check/rules/run-rules";

const anchor = (href: string, text: string): string => `<a href="${href}">${text}</a>`;

describe("seo-utm-outbound-links", () => {
    it("reports links to other sites that carry utm_source", () => {
        const body = [
            anchor("https://partner.test/angebot?utm_source=example.test&amp;utm_medium=link", "a"),
            anchor("https://partner.test/b?utm_source=x", "b"),
        ].join("");
        const findings = runRules([utmOutboundLinks], scan([pageAt("/", goodHtml("", body))]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { count: 2, link: "https://partner.test/angebot?utm_source=example.test&utm_medium=link", url: `${ORIGIN}/` },
        ]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-utm-outbound-links", state: "found" });
    });

    it("stays silent for tagged links to the own site, for untagged outbound links and for other parameters", () => {
        const body = [
            anchor("/preise?utm_source=newsletter", "a"),
            anchor("https://www.example.test/x?utm_source=y", "b"),
            anchor("https://partner.test/c", "c"),
            anchor("https://partner.test/d?ref=1", "d"),
        ].join("");

        expect(runRules([utmOutboundLinks], scan([pageAt("/", goodHtml("", body))]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(utmOutboundLinks, [{ count: 2, link: "https://partner.test/?utm_source=x", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
