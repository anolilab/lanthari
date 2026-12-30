import { describe, expect, it } from "vitest";

import type { InformationPageFacts } from "@/lib/site-check/a11y/types";
import { documentPage, GOOD_INFORMATION, NO_INFORMATION, ORIGIN, pass, result, scan, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";
import a11yInfoPageAuthority from "@/lib/site-check/rules/a11y/info-page-authority";
import a11yInfoPageAxe from "@/lib/site-check/rules/a11y/info-page-axe";
import a11yInfoPageLinks from "@/lib/site-check/rules/a11y/info-page-links";
import a11yInfoPageMissing from "@/lib/site-check/rules/a11y/info-page-missing";
import a11yInfoPageOk from "@/lib/site-check/rules/a11y/info-page-ok";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

const URL_OF_PAGE = `${ORIGIN}/barrierefreiheit`;

const withInformation = (information: InformationPageFacts, pageOverrides = {}) =>
    scan([scanned("/", "start"), scanned("/barrierefreiheit", "accessibility-information", pageOverrides)], { information });

describe("a11y-info-page-missing", () => {
    it("reports, by text search, that no page and no terms section was found", () => {
        const findings = runRules([a11yInfoPageMissing], scan([scanned("/"), scanned("/impressum", "legal")], { information: NO_INFORMATION }));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "heuristic",
            needsLegalReview: true,
            ruleId: "a11y-info-page-missing",
            severity: "medium",
            state: "not-found-by-text-search",
            stepKey: "a11y-information-page",
            values: { pages: 2 },
        });
    });

    it("stays silent when a page or a terms section holds the information", () => {
        expect(runRules([a11yInfoPageMissing], withInformation(GOOD_INFORMATION))).toStrictEqual([]);
        expect(runRules([a11yInfoPageMissing], withInformation({ ...GOOD_INFORMATION, kind: "terms-section" }))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yInfoPageMissing, [{ pages: 3 }])).toStrictEqual([]);
    });
});

describe("a11y-info-page-authority", () => {
    it("reports a page that names no authority, as not found by text search", () => {
        const findings = runRules([a11yInfoPageAuthority], withInformation({ ...GOOD_INFORMATION, authorityNamed: false }));

        expect(
            findings.map(({ state, values }) => {
                return { state, values };
            }),
        ).toStrictEqual([{ state: "not-found-by-text-search", values: { url: URL_OF_PAGE } }]);
    });

    it("is not tested when the page was not read, and when it was cut and names none", () => {
        expect(
            runRules([a11yInfoPageAuthority], withInformation({ ...GOOD_INFORMATION, authorityNamed: undefined })).map((finding) => [
                finding.state,
                finding.values.reason,
            ]),
        ).toStrictEqual([["not-tested", "page-not-read"]]);
        expect(
            runRules([a11yInfoPageAuthority], withInformation({ ...GOOD_INFORMATION, authorityNamed: false, truncated: true })).map((finding) => [
                finding.state,
                finding.values.reason,
            ]),
        ).toStrictEqual([["not-tested", "truncated"]]);
    });

    it("stays silent when an authority is named and when there is no information to read", () => {
        expect(runRules([a11yInfoPageAuthority], withInformation(GOOD_INFORMATION))).toStrictEqual([]);
        expect(runRules([a11yInfoPageAuthority], scan([scanned("/")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yInfoPageAuthority, [{ url: URL_OF_PAGE }])).toStrictEqual([]);
    });
});

describe("a11y-info-page-links", () => {
    it("reports a page that only some of the read selected pages link to", () => {
        const findings = runRules([a11yInfoPageLinks], withInformation({ ...GOOD_INFORMATION, linkedFrom: 1 }));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ kind: "heuristic", severity: "low", state: "found", values: { linkable: 3, linked: 1, url: URL_OF_PAGE } });
    });

    it("is not tested when no selected page could be read", () => {
        expect(
            runRules([a11yInfoPageLinks], withInformation({ ...GOOD_INFORMATION, linkable: 0, linkedFrom: 0 })).map((finding) => [
                finding.state,
                finding.values.reason,
            ]),
        ).toStrictEqual([["not-tested", "page-not-read"]]);
    });

    it("is not tested when the holder is a terms page that was not read: it is no page that is known to hold the information, so it is not told as one that is not linked", () => {
        expect(
            runRules([a11yInfoPageLinks], withInformation({ ...GOOD_INFORMATION, authorityNamed: undefined, kind: "terms-section", linkedFrom: 0 })).map(
                (finding) => [finding.state, finding.values.reason],
            ),
        ).toStrictEqual([["not-tested", "page-not-read"]]);
        // A terms page that was read and holds the section is judged as before.
        expect(
            runRules([a11yInfoPageLinks], withInformation({ ...GOOD_INFORMATION, kind: "terms-section", linkedFrom: 0 })).map((finding) => finding.state),
        ).toStrictEqual(["found"]);
    });

    it("stays silent when every page links to it", () => {
        expect(runRules([a11yInfoPageLinks], withInformation(GOOD_INFORMATION))).toStrictEqual([]);
        expect(runRules([a11yInfoPageLinks], scan([scanned("/")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yInfoPageLinks, [{ linkable: 3, linked: 1, url: URL_OF_PAGE }])).toStrictEqual([]);
    });
});

describe("a11y-info-page-axe", () => {
    it("reports errors that axe finds on the information page itself", () => {
        const findings = runRules(
            [a11yInfoPageAxe],
            withInformation(GOOD_INFORMATION, { baseline: pass({ violations: [result("image-alt", "critical"), result("color-contrast", "serious")] }) }),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ kind: "measured", state: "found", values: { count: 2, rules: "image-alt, color-contrast", url: URL_OF_PAGE } });
    });

    it("is not tested when the page was not scanned or is not among the pages", () => {
        const failed = scan([scanned("/"), skipped("/barrierefreiheit", "accessibility-information", "error")], { information: GOOD_INFORMATION });

        expect(runRules([a11yInfoPageAxe], failed).map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "error"]]);
        expect(
            runRules([a11yInfoPageAxe], scan([scanned("/")], { information: GOOD_INFORMATION })).map((finding) => [finding.state, finding.values.reason]),
        ).toStrictEqual([["not-tested", "page-not-read"]]);
        expect(
            runRules([a11yInfoPageAxe], scan([scanned("/"), documentPage("/barrierefreiheit")], { information: GOOD_INFORMATION })).map((finding) => [
                finding.state,
                finding.values.reason,
            ]),
        ).toStrictEqual([["not-tested", "not-a-page"]]);
    });

    it("stays silent for a clean page and when there is no information page", () => {
        expect(runRules([a11yInfoPageAxe], withInformation(GOOD_INFORMATION))).toStrictEqual([]);
        expect(runRules([a11yInfoPageAxe], scan([scanned("/")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yInfoPageAxe, [{ count: 2, rules: "image-alt", url: URL_OF_PAGE }])).toStrictEqual([]);
    });
});

describe("a11y-info-page-ok", () => {
    it("reports the positive observation when every condition is met", () => {
        const findings = runRules([a11yInfoPageOk], withInformation(GOOD_INFORMATION));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "a11y-info-page-ok", severity: "ok", state: "ok", values: { url: URL_OF_PAGE } });
    });

    it("stays silent when any condition fails", () => {
        expect(runRules([a11yInfoPageOk], withInformation({ ...GOOD_INFORMATION, authorityNamed: false }))).toStrictEqual([]);
        expect(runRules([a11yInfoPageOk], withInformation({ ...GOOD_INFORMATION, linkedFrom: 2 }))).toStrictEqual([]);
        expect(runRules([a11yInfoPageOk], withInformation({ ...GOOD_INFORMATION, linkable: 0, linkedFrom: 0 }))).toStrictEqual([]);
        expect(
            runRules([a11yInfoPageOk], withInformation(GOOD_INFORMATION, { baseline: pass({ violations: [result("image-alt", "critical")] }) })),
        ).toStrictEqual([]);
        expect(
            runRules([a11yInfoPageOk], scan([scanned("/"), skipped("/barrierefreiheit", "accessibility-information")], { information: GOOD_INFORMATION })),
        ).toStrictEqual([]);
        expect(runRules([a11yInfoPageOk], scan([scanned("/")], { information: NO_INFORMATION }))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(a11yInfoPageOk, [{ url: URL_OF_PAGE }])).toStrictEqual([]);
    });
});
