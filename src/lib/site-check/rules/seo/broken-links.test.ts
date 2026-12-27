import { describe, expect, it } from "vitest";

import type { BrokenLink, LinkedPage } from "@/lib/site-check/http-types";
import { NO_REPORT } from "@/lib/site-check/links/fixtures";
import { anchorOf } from "@/lib/site-check/report/anchor";
import brokenLinks from "@/lib/site-check/rules/seo/broken-links";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import linksChecked from "@/lib/site-check/rules/seo/links-checked";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLACEHOLDER = /\{(\w+)\}/g;

const link = (url: string, overrides: Partial<BrokenLink> = {}): BrokenLink => {
    return { isInternal: url.startsWith(ORIGIN), problem: "status", status: 404, url, ...overrides };
};

const linked = (page: string, broken: BrokenLink[], isCovered = true): LinkedPage => {
    return { broken, isCovered, page: `${ORIGIN}${page}` };
};

const scanWith = (pages: LinkedPage[]) =>
    scan([pageAt("/", "<title>Start</title>")], { linkCheck: { checked: 4, excluded: 0, notAsked: 0, pages, report: NO_REPORT, unanswered: 0, unclear: 0 } });

const observation = (values: Record<string, number | string>): string =>
    brokenLinks.messages.en.observation.replaceAll(PLACEHOLDER, (_match, name: string) => String(values[name]));

describe("seo-broken-links", () => {
    it("reports nothing without a link check, as in the public check", () => {
        expect(runRules([brokenLinks], scan([pageAt("/", "<title>Start</title>")]))).toStrictEqual([]);
    });

    it("reports one finding for each page that links to broken targets, and none for a page that does not", () => {
        const findings = runRules(
            [brokenLinks],
            scanWith([
                linked("/", [link(`${ORIGIN}/a`), link("https://elsewhere.test/b", { status: 500 })]),
                linked("/clean", []),
                linked("/other", [link("https://elsewhere.test/c", { problem: "dns", status: undefined })]),
            ]),
        );

        expect(findings.map((finding) => finding.page)).toStrictEqual([`${ORIGIN}/#links`, `${ORIGIN}/other#links`]);
        expect(findings.map((finding) => finding.values.count)).toStrictEqual([2, 1]);
        expect(findings[0]?.values.targets).toBe(`${ORIGIN}/a (404), https://elsewhere.test/b (500)`);
        expect(findings[1]?.values.targets).toBe("https://elsewhere.test/c (DNS)");
    });

    it("is medium when a target is on the site and low when all are elsewhere", () => {
        const findings = runRules(
            [brokenLinks],
            scanWith([linked("/", [link("https://elsewhere.test/b"), link(`${ORIGIN}/a`)]), linked("/other", [link("https://elsewhere.test/c")])]),
        );

        expect(findings.map((finding) => finding.severity)).toStrictEqual(["medium", "low"]);
    });

    it("names the targets of the site first and at most three, and cuts a long list", () => {
        const many = Array.from({ length: 5 }, (_unused, index) => link(`https://elsewhere.test/${String(index)}`));
        const [finding] = runRules([brokenLinks], scanWith([linked("/", [...many, link(`${ORIGIN}/mine`)])]));

        expect(finding?.values.targets).toBe(`${ORIGIN}/mine (404), https://elsewhere.test/0 (404), https://elsewhere.test/1 (404) …`);
        expect(finding?.values.count).toBe(6);
    });

    it("keeps no measured value in a code span, so the anchor is the rule and the page and does not change with the targets", () => {
        const first = runRules([brokenLinks], scanWith([linked("/", [link(`${ORIGIN}/a`)])]))[0];
        const second = runRules(
            [brokenLinks],
            scanWith([linked("/", [link(`${ORIGIN}/b`), link("https://elsewhere.test/c", { problem: "tls", status: undefined })])]),
        )[0];
        const anchor = (values: Record<string, number | string> | undefined): string => anchorOf("seo-broken-links", observation(values ?? {}));

        expect(anchor(first?.values)).toBe(`seo-broken-links|${ORIGIN}/`);
        expect(anchor(second?.values)).toBe(anchor(first?.values));
    });

    it("has the finding's page as an address that a page read again resolves to", () => {
        const [finding] = runRules([brokenLinks], scanWith([linked("/", [link(`${ORIGIN}/a`)])]));

        expect(new URL(finding?.page ?? "").hash).toBe("#links");
        expect(finding?.values.url).toBe(`${ORIGIN}/`);
    });
});

describe("seo-links-checked", () => {
    it("states what was asked and what could not be judged, once for the site", () => {
        const result = runRules(
            [linksChecked],
            scan([pageAt("/", "x")], { linkCheck: { checked: 40, excluded: 4, notAsked: 3, pages: [], report: NO_REPORT, unanswered: 2, unclear: 5 } }),
        );

        expect(result.map((finding) => [finding.state, finding.severity, finding.page, finding.values])).toStrictEqual([
            ["ok", "ok", undefined, { checked: 40, excluded: 4, left: 3, open: 2, unclear: 5 }],
        ]);
    });

    it("says nothing without a link check or when no address was asked", () => {
        expect(runRules([linksChecked], scan([pageAt("/", "x")]))).toStrictEqual([]);
        expect(
            runRules(
                [linksChecked],
                scan([pageAt("/", "x")], { linkCheck: { checked: 0, excluded: 0, notAsked: 0, pages: [], report: NO_REPORT, unanswered: 0, unclear: 0 } }),
            ),
        ).toStrictEqual([]);
    });
});
