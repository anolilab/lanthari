import { describe, expect, it } from "vitest";

import type { FocusStep, ProbePage } from "@/lib/site-check/a11y/probes.server";
import { judgeFocus, runProbes } from "@/lib/site-check/a11y/probes.server";
import type { A11yFocusFacts, A11yPage, A11yProbeNodes, A11yProbes } from "@/lib/site-check/a11y/types";
import { formatMessage } from "@/lib/site-check/message";
import { scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import a11yFocusHiddenElement from "@/lib/site-check/rules/a11y/probe-focus-hidden-element";
import a11yFocusNotVisible from "@/lib/site-check/rules/a11y/probe-focus-not-visible";
import a11yFocusOrderJump from "@/lib/site-check/rules/a11y/probe-focus-order-jump";
import a11yFocusOrderVisual from "@/lib/site-check/rules/a11y/probe-focus-order-visual";
import a11yFocusTrap from "@/lib/site-check/rules/a11y/probe-focus-trap";
import a11yKeyboardUnreachable from "@/lib/site-check/rules/a11y/probe-keyboard-unreachable";
import a11yProbeNotRun from "@/lib/site-check/rules/a11y/probe-not-run";
import a11yReflowHorizontalScroll from "@/lib/site-check/rules/a11y/probe-reflow";
import { judgedByRule, PROBE_OF_RULE } from "@/lib/site-check/rules/a11y/probe-shared";
import a11yTextSpacingClipped from "@/lib/site-check/rules/a11y/probe-text-spacing";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

import { PROBE_RULES } from "../../../../../apps/service/lunora/lib/findings";

/** The probe rules on hand-written probe results: what each reports, for which pages, and what it leaves alone. */

const BRACES = /[{}]/;

const none: A11yProbeNodes = { count: 0, selectors: [] };
const some = (...selectors: string[]): A11yProbeNodes => {
    return { count: selectors.length, selectors };
};

const cleanFocus: A11yFocusFacts = { hidden: none, jumps: none, notVisible: none, presses: 12, trap: undefined };

const clean: A11yProbes = {
    focus: { ...cleanFocus, state: "done" },
    reflow: { elements: none, overflows: false, state: "done" },
    spacing: { clipped: none, state: "done" },
};

const withProbes = (path: string, probes: Partial<A11yProbes>): A11yPage => scanned(path, "start", { probes: { ...clean, ...probes } });
const focus = (facts: Partial<A11yFocusFacts>): A11yProbes["focus"] => {
    return { ...cleanFocus, ...facts, state: "done" };
};

const text = (template: string, values: Record<string, number | string>): string =>
    formatMessage(template, values)
        .map((segment) => segment.value)
        .join("");

describe("the probe rules", () => {
    it("report nothing for a clean page, a page without probes and a page that was not scanned", () => {
        const pages = [
            withProbes("/", {}),
            scanned("/ohne"),
            { ...withProbes("/nicht", { reflow: { elements: some("div.x"), overflows: true, state: "done" } }), state: "not-scanned" as const },
        ];
        const findings = runRules(accessibilityRules, scan(pages)).filter(
            (finding) => finding.ruleId.startsWith("a11y-reflow") || finding.ruleId.startsWith("a11y-focus") || finding.ruleId === "a11y-text-spacing-clipped",
        );

        expect(findings).toStrictEqual([]);
    });

    it("report a page that scrolls sideways once for that page, with the elements named in plain text", () => {
        const wide = withProbes("/breit", { reflow: { elements: some("body > div.wide", "section.grid"), overflows: true, state: "done" } });
        const findings = runRules(
            [a11yReflowHorizontalScroll],
            scan([withProbes("/", {}), wide, withProbes("/auch", { reflow: { elements: none, overflows: true, state: "done" } })]),
        );

        expect(findings.map((finding) => [finding.page, finding.severity, finding.kind, finding.state])).toStrictEqual([
            ["https://example.test/breit", "medium", "measured", "found"],
            ["https://example.test/auch", "medium", "measured", "found"],
        ]);
        expect(findings[0]?.values).toMatchObject({ namedDe: "Betroffen sind body > div.wide, section.grid.", nodes: 2, url: "https://example.test/breit" });
        expect(findings[1]?.values.namedDe).toBe("Ein einzelnes Element ließ sich nicht benennen.");

        // The page is the only code span, so a finding keeps its anchor when the element that is too wide changes.
        const [first, second] = findings.map((finding) => formatMessage(a11yReflowHorizontalScroll.messages.en.observation, finding.values));

        expect(first?.filter((segment) => segment.kind === "code").map((segment) => segment.value)).toStrictEqual(["https://example.test/breit"]);
        expect(second?.filter((segment) => segment.kind === "code").map((segment) => segment.value)).toStrictEqual(["https://example.test/auch"]);
    });

    it("report cut-off text as a heuristic, and name how many more there are than are listed", () => {
        const page = withProbes("/", { spacing: { clipped: { count: 7, selectors: ["a", "b", "c", "d", "e"] }, state: "done" } });
        const [finding] = runRules([a11yTextSpacingClipped], scan([page]));

        expect(finding).toMatchObject({ kind: "heuristic", page: "https://example.test/", severity: "medium", state: "found" });
        expect(finding?.values.namedEn).toBe("Affected are a, b, c, d, e (and 2 more).");
    });

    it("report each focus result by its own rule with the severity of the plan", () => {
        const page = withProbes("/", {
            focus: focus({ hidden: some("a.off"), jumps: some("a.up"), notVisible: some("button.plain", "a.plain"), trap: "input#stuck" }),
        });
        const findings = runRules([a11yFocusTrap, a11yFocusNotVisible, a11yFocusOrderJump, a11yFocusHiddenElement], scan([page]));

        expect(findings.map((finding) => [finding.ruleId, finding.severity, finding.kind])).toStrictEqual([
            ["a11y-focus-trap", "high", "measured"],
            ["a11y-focus-not-visible", "medium", "heuristic"],
            ["a11y-focus-order-jump", "low", "heuristic"],
            ["a11y-focus-hidden-element", "medium", "heuristic"],
        ]);
        expect(findings[0]?.values).toMatchObject({ selector: "input#stuck", url: "https://example.test/" });
        expect(findings[1]?.values).toMatchObject({ nodes: 2 });
    });

    it("report controls Tab never reached, and the focus order against the reading order, each by its own rule and only as an observation", () => {
        const page = withProbes("/", { focus: focus({ unreachable: some("div#menu", "span.close"), visualOrder: some("a.third") }) });
        const findings = runRules([a11yKeyboardUnreachable, a11yFocusOrderVisual], scan([page]));

        expect(findings.map((finding) => [finding.ruleId, finding.severity, finding.kind, finding.state])).toStrictEqual([
            ["a11y-keyboard-unreachable", "medium", "heuristic", "found"],
            ["a11y-focus-order-visual", "low", "heuristic", "found"],
        ]);
        expect(findings[0]?.values).toMatchObject({ nodes: 2, url: "https://example.test/" });
        expect(findings[0]?.locations).toStrictEqual([
            { page: "https://example.test/", selector: "div#menu" },
            { page: "https://example.test/", selector: "span.close" },
        ]);
    });

    it("report nothing for either when the lists are empty, and when a ticket from an older engine has no such lists", () => {
        const clearLists = withProbes("/", { focus: focus({ unreachable: none, visualOrder: none }) });
        const older = withProbes("/alt", { focus: focus({ unreachable: undefined, visualOrder: undefined }) });

        expect(runRules([a11yKeyboardUnreachable, a11yFocusOrderVisual], scan([clearLists, older]))).toStrictEqual([]);
    });

    it("judge the controls Tab never reached only on a page whose walk went round the whole order", () => {
        const pages = [withProbes("/ganz", { focus: focus({ unreachable: none }) }), withProbes("/teil", { focus: focus({ unreachable: undefined }) })];
        const judged = judgedByRule(scan(pages));

        expect(judged["a11y-keyboard-unreachable"]).toStrictEqual(["https://example.test/ganz"]);
        expect(judged["a11y-focus-order-visual"]).toStrictEqual(["https://example.test/ganz", "https://example.test/teil"]);
    });

    it("name a probe that did not finish as not tested with its reason, on the pages that were scanned", () => {
        const page = scanned("/", "start", {
            probes: { focus: { reason: "timeout", state: "not-tested" }, reflow: { reason: "error", state: "not-tested" }, spacing: clean.spacing },
        });
        const findings = runRules([a11yProbeNotRun], scan([page, scanned("/ohne")]));

        expect(findings.map((finding) => [finding.state, finding.values.reason, finding.values.probeEn, finding.values.url])).toStrictEqual([
            ["not-tested", "timeout", "keyboard focus", "https://example.test/"],
            ["not-tested", "error", "reflow at 320 pixels", "https://example.test/"],
        ]);
    });

    it("list for each rule the pages its probe judged, and leave out a page whose probe did not finish or did not run", () => {
        const pages = [
            withProbes("/", {}),
            scanned("/spaet", "contact", { probes: { ...clean, focus: { reason: "deadline", state: "not-tested" } } }),
            scanned("/ohne", "legal"),
            { ...withProbes("/weg", {}), state: "not-scanned" as const },
        ];
        const judged = judgedByRule(scan(pages));

        expect(judged["a11y-focus-trap"]).toStrictEqual(["https://example.test/"]);
        expect(judged["a11y-reflow-horizontal-scroll"]).toStrictEqual(["https://example.test/", "https://example.test/spaet"]);
        expect(Object.values(judged).every((list) => !list.includes("https://example.test/ohne"))).toBe(true);
        expect(judgedByRule(scan([]))["a11y-focus-trap"]).toStrictEqual([]);
    });

    it("name the same eight rules as the service, which settles their findings by those lists", () => {
        expect(new Set(Object.keys(PROBE_OF_RULE))).toStrictEqual(new Set(PROBE_RULES));

        for (const id of Object.keys(PROBE_OF_RULE)) {
            expect(accessibilityRules.map((rule) => rule.id)).toContain(id);
        }
    });

    it("have complete texts in both languages, and put no measured value in a code span", () => {
        const page = withProbes("/", {
            focus: focus({
                hidden: some("a.off"),
                jumps: some("a.up"),
                notVisible: some("button.plain"),
                trap: "input#stuck",
                unreachable: some("div#menu"),
                visualOrder: some("a.third"),
            }),
            reflow: { elements: some("div.wide"), overflows: true, state: "done" },
            spacing: { clipped: some("div.box"), state: "done" },
        });

        for (const rule of [
            a11yReflowHorizontalScroll,
            a11yTextSpacingClipped,
            a11yFocusTrap,
            a11yFocusNotVisible,
            a11yFocusOrderJump,
            a11yFocusOrderVisual,
            a11yKeyboardUnreachable,
            a11yFocusHiddenElement,
        ]) {
            const results = runRules([rule], scan([page]));

            expect(results, rule.id).toHaveLength(1);
            expect(catalogProblems(rule, [results[0]?.values ?? {}]), rule.id).toStrictEqual([]);

            for (const locale of ["de", "en"] as const) {
                const observation = text(rule.messages[locale].observation, results[0]?.values ?? {});
                const spans = rule.messages[locale].observation.match(/`[^`]*`/g) ?? [];

                expect(spans, `${rule.id} ${locale}`).toStrictEqual(["`{url}`"]);
                expect(observation, rule.id).not.toMatch(BRACES);
            }
        }

        const notRun = runRules([a11yProbeNotRun], scan([scanned("/", "start", { probes: { ...clean, focus: { reason: "timeout", state: "not-tested" } } })]));

        expect(catalogProblems(a11yProbeNotRun, [notRun[0]?.values ?? {}])).toStrictEqual([]);
    });
});

describe("judging the elements focus reached", () => {
    const step = (id: number, top: number, extra: Partial<FocusStep> = {}): FocusStep => {
        return {
            changed: true,
            height: 20,
            id,
            isFixed: false,
            isHidden: false,
            isModal: false,
            isOpaque: false,
            isRtl: false,
            left: 0,
            selector: `el${String(id)}`,
            top,
            viewport: 800,
            width: 100,
            ...extra,
        };
    };

    it("finds an element that shows no focus, and does not ask a hidden element or a frame", () => {
        const facts = judgeFocus(
            [
                step(1, 0),
                step(2, 100, { changed: false }),
                step(3, 200, { changed: false, isHidden: true }),
                step(4, 300, { changed: false, isOpaque: true }),
                step(5, 400, { changed: undefined }),
            ],
            5,
            undefined,
        );

        expect(facts.notVisible).toStrictEqual({ count: 1, selectors: ["el2"] });
        expect(facts.hidden).toStrictEqual({ count: 1, selectors: ["el3"] });
    });

    it("finds a jump back of more than a viewport, and none of exactly a viewport, nor around a fixed element", () => {
        expect(judgeFocus([step(1, 3000), step(2, 100)], 2, undefined).jumps).toStrictEqual({ count: 1, selectors: ["el2"] });
        expect(judgeFocus([step(1, 900), step(2, 100)], 2, undefined).jumps.count).toBe(0);
        expect(judgeFocus([step(1, 3000), step(2, 100, { isFixed: true })], 2, undefined).jumps.count).toBe(0);
        expect(judgeFocus([step(1, 0), step(2, 3000), step(3, 3100)], 3, undefined).jumps.count).toBe(0);
    });

    it("finds an element that focus reaches against the reading direction, and leaves the next column, a fixed element and a right-to-left page alone", () => {
        // Back up the page by more than a line, and back to the left along one row.
        expect(judgeFocus([step(1, 400), step(2, 200)], 2, undefined).visualOrder).toStrictEqual({ count: 1, selectors: ["el2"] });
        expect(judgeFocus([step(1, 100, { left: 600 }), step(2, 100, { left: 100 })], 2, undefined).visualOrder).toStrictEqual({
            count: 1,
            selectors: ["el2"],
        });
        // The column to the right starts higher up: the order of the page. The same row going right is the order too.
        expect(judgeFocus([step(1, 600, { left: 0 }), step(2, 100, { left: 400 })], 2, undefined).visualOrder?.count).toBe(0);
        expect(judgeFocus([step(1, 100, { left: 0 }), step(2, 100, { left: 300 })], 2, undefined).visualOrder?.count).toBe(0);
        // A small step back, a fixed element and a page that reads from right to left are not judged.
        expect(judgeFocus([step(1, 150), step(2, 100)], 2, undefined).visualOrder?.count).toBe(0);
        expect(judgeFocus([step(1, 400), step(2, 200, { isFixed: true })], 2, undefined).visualOrder?.count).toBe(0);
        expect(judgeFocus([step(1, 100, { isRtl: true, left: 600 }), step(2, 100, { isRtl: true, left: 100 })], 2, undefined).visualOrder?.count).toBe(0);
    });

    it("counts a jump back of more than a viewport once, as a jump and not again as a departure from the reading order", () => {
        const facts = judgeFocus([step(1, 3000), step(2, 100)], 2, undefined);

        expect(facts.jumps.count).toBe(1);
        expect(facts.visualOrder?.count).toBe(0);
    });

    it("keeps the trap and counts what it names beyond the five it lists", () => {
        const many = Array.from({ length: 8 }, (_value, index) => step(index + 1, index * 10, { changed: false }));
        const facts = judgeFocus(many, 8, "input#stuck");

        expect(facts.trap).toBe("input#stuck");
        expect(facts.notVisible.count).toBe(8);
        expect(facts.notVisible.selectors).toHaveLength(5);
    });
});

describe("running out of time", () => {
    /** A page whose first program never answers, as a page whose script hangs would not. */
    const hanging = () => {
        const calls: string[] = [];
        const page = {
            evaluate: async () => {
                calls.push("evaluate");

                return new Promise<never>(() => {});
            },
            keyboard: {
                press: async () => {
                    calls.push("press");
                },
            },
            setViewportSize: async () => {
                calls.push("viewport");
            },
            viewportSize: () => {
                return { height: 800, width: 1280 };
            },
            waitForTimeout: async () => {
                calls.push("wait");
            },
        };

        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a stand-in for the part of the page the probes use
        return { calls, page: page as unknown as ProbePage };
    };

    it("starts no other probe on a page after one that timed out, since its program may still hold the page", async () => {
        const { calls, page } = hanging();
        const probes = await runProbes(page, { budgetMs: 700 });

        expect(probes.spacing).toStrictEqual({ reason: "timeout", state: "not-tested" });
        expect(probes.reflow).toStrictEqual({ reason: "timeout", state: "not-tested" });
        expect(probes.focus).toStrictEqual({ reason: "timeout", state: "not-tested" });
        expect(calls).toStrictEqual(["evaluate"]);
    });

    it("gives deadline, and runs nothing, when there is not enough time to start", async () => {
        const { calls, page } = hanging();
        const probes = await runProbes(page, { budgetMs: 100 });

        expect([probes.spacing, probes.reflow, probes.focus].map((probe) => (probe.state === "not-tested" ? probe.reason : probe.state))).toStrictEqual([
            "deadline",
            "deadline",
            "deadline",
        ]);
        expect(calls).toStrictEqual([]);
    });
});

describe("what a page sends back", () => {
    it("is cut to selector characters and a sane count, so it can be read as prose and cannot be made large", async () => {
        const page = {
            evaluate: async () => {
                return {
                    count: 1e12,
                    kind: "none",
                    overflows: true,
                    selectors: ["div`x{y}.z > a:nth-of-type(2)", 7, "<script>alert(1)</script>", "x".repeat(500)],
                };
            },
            keyboard: { press: async () => {} },
            setViewportSize: async () => {},
            viewportSize: () => null,
            waitForTimeout: async () => {},
        };
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a stand-in for the part of the page the probes use
        const probes = await runProbes(page as unknown as ProbePage, { budgetMs: 3000 });

        expect(probes.spacing.state === "done" && probes.spacing.clipped.selectors).toStrictEqual([
            "divxy.z > a:nth-of-type(2)",
            "script>alert(1)script>",
            `${"x".repeat(199)}…`,
        ]);
        expect(probes.spacing.state === "done" && probes.spacing.clipped.count).toBe(1_000_000);
    });
});
