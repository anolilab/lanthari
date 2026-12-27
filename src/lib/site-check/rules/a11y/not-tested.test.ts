import { describe, expect, it } from "vitest";

import { STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";
import { formatMessage } from "@/lib/site-check/message";
import a11yClosedRegions from "@/lib/site-check/rules/a11y/closed-regions";
import a11yCoverage from "@/lib/site-check/rules/a11y/coverage";
import a11yDocumentNotTested from "@/lib/site-check/rules/a11y/document-not-tested";
import { documentPage, GOOD_INFORMATION, pass, result, scan, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";
import a11yPageNotScanned from "@/lib/site-check/rules/a11y/page-not-scanned";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

const text = (template: string, values: Record<string, number | string>): string =>
    formatMessage(template, values)
        .map((segment) => segment.value)
        .join("");

describe("a11y-coverage", () => {
    it("prints the coverage sentence and the not-tested list for a run without a single violation", () => {
        const findings = runRules(accessibilityRules, scan([scanned("/"), scanned("/kontakt", "contact")], { information: GOOD_INFORMATION }));
        const coverage = findings.find((finding) => finding.ruleId === "a11y-coverage");

        expect(findings.some((finding) => finding.state === "found")).toBe(false);
        expect(coverage).toMatchObject({ kind: "measured", needsLegalReview: false, state: "not-tested" });
        // The fixture knows eight rules, of which five count, and the four criteria the browser probes measure (none of them tagged in the fixture) add to them. The numbers are small and computed (2.5.8 is not in the 2.1 baseline).
        expect(coverage?.values).toMatchObject({ automated: 9, baselineAutomated: 8, baselineTotal: 50, pages: 2, rest: 46, total: 55, version: "4.14.1" });
        expect(coverage?.values.reason).toBe("method-note");
        expect(String(coverage?.values.criteria)).toContain("1.2.1 Audio-only and Video-only (Prerecorded)");
        expect(String(coverage?.values.criteria)).not.toContain("1.1.1 ");
    });

    it("does not count a retired rule, an experimental rule or a level AAA tag", () => {
        const { criteria } = runRules([a11yCoverage], scan([])).at(0)?.values ?? {};

        expect(String(criteria)).toContain("1.2.1 ");
        expect(String(criteria)).toContain("1.3.4 ");
        expect(String(criteria)).not.toContain("2.1.3");
    });

    it("is there when no page could be scanned", () => {
        expect(runRules([a11yCoverage], scan([], { notRun: "browser-unavailable" })).map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("says which standard it uses, and never that a site is accessible or that the law applies", () => {
        const [finding] = runRules([a11yCoverage], scan([scanned("/")]));
        const values = finding?.values ?? {};

        expect(text(a11yCoverage.messages.en.observation, values)).toContain(
            "Neither the BFSG nor its ordinance names a standard. Under § 4 BFSG, conformity with the requirements is presumed where harmonised standards are met whose references are published in the Official Journal of the European Union. This check uses WCAG 2.1 AA as its baseline.",
        );
        expect(text(a11yCoverage.messages.de.observation, values)).toContain(STANDARD_LINE.de);
        expect(text(a11yCoverage.messages.en.observation, values)).toContain("of 55 WCAG 2.2 success criteria");
        expect(text(a11yCoverage.messages.en.observation, values)).toContain("The rest need a person");
    });

    it("has a complete catalog", () => {
        const [finding] = runRules([a11yCoverage], scan([scanned("/")]));

        expect(catalogProblems(a11yCoverage, [finding?.values ?? {}])).toStrictEqual([]);
    });
});

describe("a11y-closed-regions", () => {
    it("always says that closed menus and dialogs were not tested", () => {
        expect(runRules([a11yClosedRegions], scan([scanned("/"), skipped("/x")]))).toMatchObject([
            { state: "not-tested", values: { pages: 1, reason: "method-note" } },
        ]);
        expect(runRules([a11yClosedRegions], scan([]))).toMatchObject([{ state: "not-tested", values: { pages: 0, reason: "method-note" } }]);
        expect(a11yClosedRegions.messages.en.title).toBe("Closed menus and dialogs were not tested");
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yClosedRegions, [{ pages: 2 }])).toStrictEqual([]);
    });
});

describe("a11y-page-not-scanned", () => {
    it("reports a page that failed with its reason, never as clean", () => {
        const findings = runRules([a11yPageNotScanned], scan([scanned("/"), skipped("/slow", "contact", "timeout"), skipped("/gone", "legal", "error")]));

        expect(findings.map((finding) => [finding.state, finding.values.reason, finding.values.url])).toStrictEqual([
            ["not-tested", "timeout", "https://example.test/slow"],
            ["not-tested", "error", "https://example.test/gone"],
        ]);
    });

    it("reports a run that could not start, and leaves documents to their own rule", () => {
        expect(runRules([a11yPageNotScanned], scan([], { notRun: "browser-unavailable" })).map((finding) => finding.values.reason)).toStrictEqual([
            "browser-unavailable",
        ]);
        expect(runRules([a11yPageNotScanned], scan([documentPage("/a.pdf")]))).toStrictEqual([]);
    });

    it("stays silent when every page was scanned", () => {
        expect(
            runRules([a11yPageNotScanned], scan([scanned("/", "start", { baseline: pass({ violations: [result("image-alt", "serious")] }) })])),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yPageNotScanned, [{ count: 1, reason: "timeout", url: "https://example.test/" }])).toStrictEqual([]);
    });
});

describe("a11y-document-not-tested", () => {
    it("lists the linked document as not tested", () => {
        const findings = runRules([a11yDocumentNotTested], scan([scanned("/"), documentPage("/files/info.pdf")]));

        expect(
            findings.map(({ state, values }) => {
                return { state, values };
            }),
        ).toStrictEqual([{ state: "not-tested", values: { reason: "method-note", url: "https://example.test/files/info.pdf" } }]);
    });

    it("stays silent without a document", () => {
        expect(runRules([a11yDocumentNotTested], scan([scanned("/")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yDocumentNotTested, [{ url: "https://example.test/a.pdf" }])).toStrictEqual([]);
    });
});
