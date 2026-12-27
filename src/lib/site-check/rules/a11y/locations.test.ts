import { describe, expect, it } from "vitest";

import { collectShots } from "@/lib/site-check/a11y/collect-shots";
import type { A11yNode, A11yProbes, A11yRuleResult, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { ORIGIN, pass, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import a11yBestPractice from "@/lib/site-check/rules/a11y/best-practice";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import { MAX_LOCATIONS } from "@/lib/site-check/rules/a11y/shared";
import a11yViolation from "@/lib/site-check/rules/a11y/violation";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { runRules } from "@/lib/site-check/rules/run-rules";

import { storedFindings } from "../../../../../apps/service/lunora/lib/findings";

/**
 * A finding's key is its rule and the code spans of its observation, so listing more elements must never change it: every
 * run that listed one element would otherwise report the finding as fixed and a new one in its place. For an axe rule the key
 * is the rule and the axe rule only: one rule and one kind of violation are one finding over every page and every check, so the
 * page and the element the observation names first (which depend on the pages a check scanned) are no part of it.
 */

const node = (selector: string, index: number): A11yNode => {
    return { selector, snippet: `<img class="x${String(index)}">` };
};

const imageAlt = (selectors: string[], nodeCount = selectors.length): A11yRuleResult => {
    return { id: "image-alt", impact: "critical", nodeCount, nodes: selectors.map((selector, index) => node(selector, index)) };
};

/** The same three pages, with the first element of the first page fixed and the number of further elements as given. */
const scanWith = (perPage: number): AccessibilityScan =>
    scan(
        ["/", "/a", "/b"].map((path) =>
            scanned(path, "start", {
                baseline: pass({
                    violations: [
                        imageAlt(
                            Array.from({ length: perPage }, (_, index) =>
                                path === "/" && index === 0 ? "img.logo" : `img.${path.slice(1) || "start"}-${String(index)}`,
                            ),
                        ),
                    ],
                }),
            }),
        ),
    );

const reportOf = (axe: AccessibilityScan) =>
    toJsonReport(buildReport(runRules(accessibilityRules, axe), { locale: "de", rules: accessibilityRules, scannedOn: "2026-12-12", site: "example.test" }));

describe("the key of an accessibility finding", () => {
    it("is the same for one element and for many", () => {
        const one = reportOf(scanWith(1)).findings.find((finding) => finding.ruleId === "a11y-violation");
        const many = reportOf(scanWith(10)).findings.find((finding) => finding.ruleId === "a11y-violation");

        expect(one?.anchor).toBe("a11y-violation|image-alt");
        expect(many?.anchor).toBe(one?.anchor);
        expect(many?.items).toStrictEqual(one?.items);
    });

    it("is the same in the service, computed from the stored report", () => {
        const keyOf = (axe: AccessibilityScan): string | undefined =>
            storedFindings(JSON.parse(JSON.stringify(reportOf(axe))) as Parameters<typeof storedFindings>[0]).find(
                (finding) => finding.ruleId === "a11y-violation",
            )?.key;

        expect(keyOf(scanWith(10))).toBe("a11y-violation|image-alt");
        expect(keyOf(scanWith(10))).toBe(keyOf(scanWith(1)));
    });
});

/** One axe result per kind of finding, on the pages given: each of the five rules that print the first page and element. */
const KINDS = [
    { axe: "image-alt", ruleId: "a11y-violation", where: (list: A11yRuleResult[]) => ({ baseline: pass({ violations: list }) }) },
    { axe: "target-size", ruleId: "a11y-violation-wcag22", where: (list: A11yRuleResult[]) => ({ wcag22: pass({ violations: list }) }) },
    { axe: "image-alt", ruleId: "a11y-needs-review", where: (list: A11yRuleResult[]) => ({ baseline: pass({ incomplete: list }) }) },
    { axe: "target-size", ruleId: "a11y-needs-review-wcag22", where: (list: A11yRuleResult[]) => ({ wcag22: pass({ incomplete: list }) }) },
    { axe: "heading-order", ruleId: "a11y-best-practice", where: (list: A11yRuleResult[]) => ({ bestPractice: pass({ violations: list }) }) },
];

describe("one rule and one kind of violation are one finding, whichever page failed first", () => {
    for (const kind of KINDS) {
        it(`${kind.ruleId}: the key does not depend on the page, the element or the pages of a batch`, () => {
            const result = (selector: string): A11yRuleResult => {
                return { id: kind.axe, impact: "serious", nodeCount: 1, nodes: [{ selector, snippet: `<b class="${selector}">` }] };
            };
            // The first check read the sample and the first batch, which fails on /a/03 and /a/07; the next read another batch, which fails on /a/35 only.
            const first = scan(["/", "/a/03", "/a/07"].map((path) => scanned(path, "start", kind.where([result(`b.${path}`)]))));
            const second = scan(["/", "/a/35"].map((path) => scanned(path, "start", path === "/" ? {} : kind.where([result(`i.${path}`)]))));
            const anchorOf = (axe: AccessibilityScan): string | undefined => reportOf(axe).findings.find((finding) => finding.ruleId === kind.ruleId)?.anchor;

            expect(anchorOf(first)).toBe(`${kind.ruleId}|${kind.axe}`);
            expect(anchorOf(second)).toBe(anchorOf(first));
        });
    }

    it("keeps a backtick in a selector or a snippet out of the key, where the report prints it as text", () => {
        const odd: A11yRuleResult = { id: "image-alt", impact: "serious", nodeCount: 1, nodes: [{ selector: "a[title=`x`]", snippet: "<a title=`y`>" }] };
        const finding = reportOf(scan([scanned("/", "start", { baseline: pass({ violations: [odd] }) })])).findings.find(
            (entry) => entry.ruleId === "a11y-violation",
        );

        expect(finding?.anchor).toBe("a11y-violation|image-alt");
    });
});

const violation = (axe: AccessibilityScan) => runRules([a11yViolation], axe)[0];

describe("the places of an accessibility finding", () => {
    it("lists the elements of every page by page and position, with the real total beside them", () => {
        const finding = violation(scanWith(10));

        expect(finding?.values["nodes"]).toBe(30);
        expect(finding?.locationsTotal).toBe(30);
        expect(finding?.locations).toHaveLength(MAX_LOCATIONS);
        // 10 on the first page, 10 on the second and the first 5 of the third: cut after the 25th, in page order.
        expect(finding?.locations?.map((location) => location.page)).toStrictEqual([
            ...Array(10).fill(`${ORIGIN}/`),
            ...Array(10).fill(`${ORIGIN}/a`),
            ...Array(5).fill(`${ORIGIN}/b`),
        ]);
        expect(finding?.locations?.[0]).toStrictEqual({ page: `${ORIGIN}/`, selector: "img.logo", snippet: '<img class="x0">' });
        expect(finding?.locations?.[24]?.selector).toBe("img.b-4");
    });

    it("keeps the first element, the first page and the counts of the observation as they were", () => {
        const finding = violation(scanWith(10));

        expect(finding?.values).toMatchObject({
            axeRule: "image-alt",
            nodes: 30,
            pages: 3,
            selector: "img.logo",
            snippet: '<img class="x0">',
            url: `${ORIGIN}/`,
        });
    });

    it("lists fewer than the total when the scan kept fewer, so the report can say it is cut", () => {
        const finding = violation(scan([scanned("/", "start", { baseline: pass({ violations: [imageAlt(["img.a", "img.b"], 112)] }) })]));

        expect(finding?.locations).toHaveLength(2);
        expect(finding?.locationsTotal).toBe(112);
    });

    it("cuts a snippet and a selector that are longer than a quote may be, and leaves a missing snippet out", () => {
        const long = `<div ${"x".repeat(400)}>`;
        const finding = violation(
            scan([
                scanned("/", "start", {
                    baseline: pass({
                        violations: [
                            {
                                id: "image-alt",
                                impact: "serious",
                                nodeCount: 2,
                                nodes: [
                                    { selector: "img.a", snippet: long },
                                    { selector: "img.b", snippet: "" },
                                ],
                            },
                        ],
                    }),
                }),
            ]),
        );

        expect(finding?.locations?.[0]?.snippet?.length).toBeLessThanOrEqual(200);
        expect(finding?.locations?.[1]).toStrictEqual({ page: `${ORIGIN}/`, selector: "img.b" });
    });

    it("keeps an attribute selector as axe wrote it, so a copy of it still finds the element", () => {
        const selector = 'a[href="/impressum"]';
        const finding = violation(scan([scanned("/", "start", { baseline: pass({ violations: [imageAlt([selector])] }) })]));

        expect(finding?.locations?.[0]?.selector).toBe(selector);
    });

    it("orders the best-practice results by page although their passes are read one after the other", () => {
        const heading = (selector: string): A11yRuleResult => {
            return { id: "heading-order", impact: "moderate", nodeCount: 1, nodes: [{ selector, snippet: "<h4>" }] };
        };
        const finding = runRules(
            [a11yBestPractice],
            scan([
                scanned("/", "start", { bestPractice: pass({ incomplete: [heading("h4.late")], violations: [heading("h3.first")] }) }),
                scanned("/a", "start", { bestPractice: pass({ violations: [heading("h3.second")] }) }),
            ]),
        )[0];

        // The first element is the first entry read, as before; the list is by page and then by position.
        expect(finding?.values["selector"]).toBe("h3.first");
        expect(finding?.locations?.map((location) => location.selector)).toStrictEqual(["h3.first", "h4.late", "h3.second"]);
    });

    it("leaves the field out of a finding that has no element", () => {
        const finding = violation(
            scan([scanned("/", "start", { baseline: pass({ violations: [{ id: "image-alt", impact: "serious", nodeCount: 1, nodes: [] }] }) })]),
        );

        expect(finding).toBeDefined();
        expect(finding !== undefined && "locations" in finding).toBe(false);
    });

    it("reaches the JSON report with the total, and the anchor is the one of a report without it", () => {
        const withPlaces = reportOf(scanWith(10)).findings.find((finding) => finding.ruleId === "a11y-violation");
        const without = reportOf(scanWith(1)).findings.find((finding) => finding.ruleId === "a11y-violation");

        expect(withPlaces?.locations).toHaveLength(25);
        expect(withPlaces?.locationsTotal).toBe(30);
        expect(without?.locations).toHaveLength(3);
        expect(withPlaces?.anchor).toBe(without?.anchor);
        expect(withPlaces?.observation).not.toContain("img.a-");
    });

    it("lists the pages of the places among the urls of the JSON finding, as the observation no longer names its first page in a code span", () => {
        const finding = reportOf(scanWith(10)).findings.find((entry) => entry.ruleId === "a11y-violation");

        expect(finding?.items).toStrictEqual(["image-alt"]);
        expect(finding?.urls).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/a`, `${ORIGIN}/b`]);
    });
});

describe("the places of a probe finding", () => {
    const probes = (overrides: Partial<A11yProbes>): A11yProbes => {
        return {
            focus: {
                hidden: { count: 0, selectors: [] },
                jumps: { count: 0, selectors: [] },
                notVisible: { count: 0, selectors: [] },
                presses: 5,
                state: "done",
                trap: undefined,
            },
            reflow: { elements: { count: 0, selectors: [] }, overflows: false, state: "done" },
            spacing: { clipped: { count: 0, selectors: [] }, state: "done" },
            ...overrides,
        };
    };

    it("lists the selectors of reflow, text spacing and focus with the page, and counts more than it names", () => {
        const findings = runRules(
            accessibilityRules,
            scan([
                scanned("/", "start", {
                    probes: probes({
                        focus: {
                            hidden: { count: 1, selectors: ["a.skip"] },
                            jumps: { count: 0, selectors: [] },
                            notVisible: { count: 0, selectors: [] },
                            presses: 5,
                            state: "done",
                            trap: "div.menu",
                        },
                        reflow: { elements: { count: 9, selectors: ["div.wide", "section.grid"] }, overflows: true, state: "done" },
                        spacing: { clipped: { count: 2, selectors: ["p.lead", "p.note"] }, state: "done" },
                    }),
                }),
            ]),
        );
        const by = (ruleId: string) => findings.find((finding) => finding.ruleId === ruleId);

        expect(by("a11y-reflow-horizontal-scroll")).toMatchObject({
            locations: [
                { page: `${ORIGIN}/`, selector: "div.wide" },
                { page: `${ORIGIN}/`, selector: "section.grid" },
            ],
            locationsTotal: 9,
        });
        expect(by("a11y-text-spacing-clipped")).toMatchObject({ locationsTotal: 2 });
        expect(by("a11y-focus-hidden-element")?.locations).toStrictEqual([{ page: `${ORIGIN}/`, selector: "a.skip" }]);
        expect(by("a11y-focus-trap")?.locations).toStrictEqual([{ page: `${ORIGIN}/`, selector: "div.menu" }]);
        expect(by("a11y-focus-trap")?.locationsTotal).toBe(1);
    });

    it("does not change the anchor: two reports with different elements name the same finding", () => {
        const anchorFor = (selectors: string[]): string | undefined =>
            reportOf(
                scan([
                    scanned("/", "start", { probes: probes({ reflow: { elements: { count: selectors.length, selectors }, overflows: true, state: "done" } }) }),
                ]),
            ).findings.find((finding) => finding.ruleId === "a11y-reflow-horizontal-scroll")?.anchor;

        // The elements are named in the observation's plain text, not in a code span: the key is the rule and the page.
        expect(anchorFor(["div.wide"])).toBe(`a11y-reflow-horizontal-scroll|${ORIGIN}/`);
        expect(anchorFor(["div.wide", "section.grid", "ul.row"])).toBe(anchorFor(["div.wide"]));
    });
});

describe("the pictures of a scan and the places of its findings", () => {
    const shot = { base64: "AAAA", height: 40, mime: "image/jpeg" as const, width: 40 };
    const pictured = (id: string, selector: string, impact: A11yRuleResult["impact"]): A11yRuleResult => {
        return {
            id,
            impact,
            nodeCount: 2,
            nodes: [
                { selector, shot, snippet: "<x>" },
                { selector: `${selector} + b`, snippet: "<y>" },
            ],
        };
    };

    it("every picture the engine lists is found by a place of a finding with the same page and selector, whichever pass and rule it comes from", () => {
        // The selector with doubled blanks is written once by the engine and once by the rules: both must normalise it alike.
        const pictures = scan([
            scanned("/", "start", {
                baseline: pass({ violations: [pictured("image-alt", "img.logo", "critical"), pictured("color-contrast", "p.a  >  span", "serious")] }),
                bestPractice: pass({ violations: [pictured("heading-order", "h3.x", "minor")] }),
                wcag22: pass({ violations: [pictured("target-size", "a.small", "moderate")] }),
            }),
            scanned("/b", "contact", { baseline: pass({ violations: [pictured("image-alt", "img.logo", "critical")] }) }),
        ]);
        const refs = collectShots(pictures);
        const findings = reportOf(pictures).findings;

        expect(refs.map((ref) => `${ref.page.replace(ORIGIN, "")} ${ref.selector}`)).toStrictEqual([
            "/ img.logo",
            "/ p.a > span",
            "/ a.small",
            "/ h3.x",
            "/b img.logo",
        ]);

        for (const ref of refs) {
            expect(
                findings.some((finding) => finding.locations?.some((place) => place.page === ref.page && place.selector === ref.selector)),
                `${ref.page} ${ref.selector}`,
            ).toBe(true);
        }
    });
});
