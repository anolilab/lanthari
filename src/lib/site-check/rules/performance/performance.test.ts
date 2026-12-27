import { describe, expect, it } from "vitest";

import { formatMessage } from "@/lib/site-check/message";
import type { PerformanceMetrics, PerformanceScan } from "@/lib/site-check/performance/types";
import { anchorOf } from "@/lib/site-check/report/anchor";
import catalogProblems from "@/lib/site-check/rules/catalog";
import performanceClsHigh from "@/lib/site-check/rules/performance/cls-high";
import { goodMetrics, measured, ORIGIN, scanOf } from "@/lib/site-check/rules/performance/fixtures";
import performanceFramesNotLoaded from "@/lib/site-check/rules/performance/frames-not-loaded";
import performanceImagesBroken from "@/lib/site-check/rules/performance/images-broken";
import performanceImagesOversized from "@/lib/site-check/rules/performance/images-oversized";
import performanceLcpSlow from "@/lib/site-check/rules/performance/lcp-slow";
import performanceMeasurementCapped from "@/lib/site-check/rules/performance/measurement-capped";
import performancePageHeavy from "@/lib/site-check/rules/performance/page-heavy";
import performancePageNotMeasured from "@/lib/site-check/rules/performance/page-not-measured";
import performanceRules from "@/lib/site-check/rules/performance/registry";
import performanceTbtHigh from "@/lib/site-check/rules/performance/tbt-high";
import performanceTtfbSlow from "@/lib/site-check/rules/performance/ttfb-slow";
import type { RuleDefinition } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { LOCALES } from "@/lib/site-check/types";

/** The severities a rule gives for one value of one number, from `undefined` (no finding) up to `high`. */
const severities = (rule: RuleDefinition<PerformanceScan>, override: Partial<PerformanceMetrics>): (string | undefined)[] =>
    runRules([rule], scanOf(measured(override))).map((finding) => finding.severity);

describe("performance rules at their limits", () => {
    it("reports a slow largest paint above 2.5 s as medium and above 4 s as high", () => {
        expect(severities(performanceLcpSlow, { lcp: 2500 })).toStrictEqual([]);
        expect(severities(performanceLcpSlow, { lcp: 2501 })).toStrictEqual(["medium"]);
        expect(severities(performanceLcpSlow, { lcp: 4000 })).toStrictEqual(["medium"]);
        expect(severities(performanceLcpSlow, { lcp: 4001 })).toStrictEqual(["high"]);
        expect(severities(performanceLcpSlow, { lcp: undefined })).toStrictEqual([]);
    });

    it("reports a layout shift above 0.1 as medium and above 0.25 as high", () => {
        expect(severities(performanceClsHigh, { cls: 0.1 })).toStrictEqual([]);
        expect(severities(performanceClsHigh, { cls: 0.101 })).toStrictEqual(["medium"]);
        expect(severities(performanceClsHigh, { cls: 0.25 })).toStrictEqual(["medium"]);
        expect(severities(performanceClsHigh, { cls: 0.251 })).toStrictEqual(["high"]);
    });

    it("reports blocking time above 200 ms as low and above 600 ms as medium, never high: it is one lab load", () => {
        expect(severities(performanceTbtHigh, { tbt: 200 })).toStrictEqual([]);
        expect(severities(performanceTbtHigh, { tbt: 201 })).toStrictEqual(["low"]);
        expect(severities(performanceTbtHigh, { tbt: 585 })).toStrictEqual(["low"]);
        expect(severities(performanceTbtHigh, { tbt: 600 })).toStrictEqual(["low"]);
        expect(severities(performanceTbtHigh, { tbt: 601 })).toStrictEqual(["medium"]);
        expect(severities(performanceTbtHigh, { tbt: 5000 })).toStrictEqual(["medium"]);
    });

    it("says that the blocking time is one lab measurement with a slowed processor, not a verdict about visitors", () => {
        for (const locale of ["de", "en"] as const) {
            const { observation, recommendation } = performanceTbtHigh.messages[locale];

            expect(observation, locale).toMatch(locale === "de" ? /einzelnen Labormessung/ : /single lab measurement/);
            expect(observation, locale).toMatch(locale === "de" ? /nicht auf einem echten Handy/ : /not on a real phone/);
            expect(observation, locale).not.toMatch(/Mittelklasse|mid-range/);
            expect(recommendation, locale).toMatch(locale === "de" ? /mehrfach nachmessen/ : /again several times/);
        }
    });

    it("reports a transfer above 3 MB as low and above 6 MB as medium", () => {
        const MB = 1024 * 1024;

        expect(severities(performancePageHeavy, { totalBytes: 3 * MB })).toStrictEqual([]);
        expect(severities(performancePageHeavy, { totalBytes: 3 * MB + 1 })).toStrictEqual(["low"]);
        expect(severities(performancePageHeavy, { totalBytes: 6 * MB })).toStrictEqual(["low"]);
        expect(severities(performancePageHeavy, { totalBytes: 6 * MB + 1 })).toStrictEqual(["medium"]);
    });

    it("reports a first byte after 800 ms as low and after 1.8 s as medium", () => {
        expect(severities(performanceTtfbSlow, { ttfb: 800 })).toStrictEqual([]);
        expect(severities(performanceTtfbSlow, { ttfb: 801 })).toStrictEqual(["low"]);
        expect(severities(performanceTtfbSlow, { ttfb: 1800 })).toStrictEqual(["low"]);
        expect(severities(performanceTtfbSlow, { ttfb: 1801 })).toStrictEqual(["medium"]);
        expect(severities(performanceTtfbSlow, { ttfb: undefined })).toStrictEqual([]);
    });

    it("reports oversized images once per page, naming the largest", () => {
        const image = (name: string, bytes: number, isOversized: boolean) => {
            return { bytes, isOversized, name, naturalWidth: 1600, shownWidth: 350 };
        };
        const findings = runRules(
            [performanceImagesOversized],
            scanOf(measured({ images: [image("a.jpg", 300_000, true), image("b.jpg", 150_000, true), image("c.jpg", 120_000, false)] })),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ severity: "low", state: "found", values: { count: 2, name: "a.jpg", sizeKb: 293, url: `${ORIGIN}/` } });
        expect(runRules([performanceImagesOversized], scanOf(measured({ images: [image("c.jpg", 120_000, false)] })))).toStrictEqual([]);
    });

    it("reports images that do not load once per page, and says nothing for a measurement that did not look", () => {
        const broken = (count: number) => runRules([performanceImagesBroken], scanOf(measured({ brokenImages: { count, name: "a.png", status: 404 } })));

        expect(broken(2)).toMatchObject([{ severity: "medium", state: "found", values: { count: 2, name: "a.png", status: 404, url: `${ORIGIN}/` } }]);
        expect(broken(0)).toStrictEqual([]);
        expect(runRules([performanceImagesBroken], scanOf(measured()))).toStrictEqual([]);
    });

    it("is silent for a page that loads well", () => {
        expect(runRules(performanceRules, scanOf(measured()))).toStrictEqual([]);
    });
});

describe("performance rules on several pages", () => {
    it("reports each page on its own and the page that was not measured as not tested with its reason", () => {
        const scan = scanOf(measured({ lcp: 5000 }), measured({ lcp: 1000 }, "/fast", "pinned"), measured({ lcp: 3000 }, "/medium", "pinned"), {
            reason: "timeout",
            role: "pinned",
            state: "not-measured",
            url: `${ORIGIN}/slow`,
        });
        const findings = runRules(performanceRules, scan);

        expect(findings.map((finding) => [finding.ruleId, finding.state, finding.severity, finding.values.url])).toStrictEqual([
            ["performance-lcp-slow", "found", "high", `${ORIGIN}/`],
            ["performance-lcp-slow", "found", "medium", `${ORIGIN}/medium`],
            ["performance-page-not-measured", "not-tested", "low", `${ORIGIN}/slow`],
        ]);
        expect(findings.at(-1)?.values.reason).toBe("timeout");
    });

    it("reports a run that gave nothing as not tested, never as a clean run", () => {
        const findings = runRules(performanceRules, { notRun: "browser-unavailable", pages: [] });

        expect(findings.map((finding) => [finding.ruleId, finding.state, finding.values.reason])).toStrictEqual([
            ["performance-page-not-measured", "not-tested", "browser-unavailable"],
        ]);
    });

    it("reports a run whose browser could not be throttled once, with that reason, not once per page", () => {
        const findings = runRules(performanceRules, {
            notRun: "not-throttled",
            pages: [
                { reason: "not-throttled", role: "start", state: "not-measured", url: `${ORIGIN}/` },
                { reason: "not-throttled", role: "pinned", state: "not-measured", url: `${ORIGIN}/a` },
            ],
        });

        expect(findings.map((finding) => finding.values.reason)).toStrictEqual(["not-throttled"]);
    });
});

describe("performance findings and their anchors", () => {
    const observationOf = (rule: RuleDefinition<PerformanceScan>, override: Partial<PerformanceMetrics>, locale: "de" | "en"): string => {
        const [finding] = runRules([rule], scanOf(measured(override)));

        if (finding === undefined) {
            throw new Error("no finding");
        }

        return formatMessage(rule.messages[locale].observation, finding.values)
            .map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value))
            .join("");
    };

    const cases: ReadonlyArray<[string, RuleDefinition<PerformanceScan>, Partial<PerformanceMetrics>, Partial<PerformanceMetrics>]> = [
        ["performance-lcp-slow", performanceLcpSlow, { lcp: 3100, lcpElement: "img (a.jpg)" }, { lcp: 4700, lcpElement: "h1" }],
        ["performance-cls-high", performanceClsHigh, { cls: 0.14 }, { cls: 0.31 }],
        ["performance-tbt-high", performanceTbtHigh, { tbt: 260 }, { tbt: 700 }],
        ["performance-page-heavy", performancePageHeavy, { totalBytes: 4_000_000 }, { totalBytes: 9_000_000 }],
        ["performance-ttfb-slow", performanceTtfbSlow, { ttfb: 900 }, { ttfb: 2200 }],
        [
            "performance-images-broken",
            performanceImagesBroken,
            { brokenImages: { count: 1, name: "a.png", status: 404 } },
            { brokenImages: { count: 3, name: "b.png", status: 500 } },
        ],
        [
            "performance-images-oversized",
            performanceImagesOversized,
            { images: [{ bytes: 300_000, isOversized: true, name: "a.jpg", naturalWidth: 1600, shownWidth: 350 }] },
            {
                images: [
                    { bytes: 900_000, isOversized: true, name: "b.webp", naturalWidth: 2400, shownWidth: 400 },
                    { bytes: 150_000, isOversized: true, name: "c.png", naturalWidth: 1200, shownWidth: 300 },
                ],
            },
        ],
    ];

    it.each(cases)(
        "%s: two different measurements of one page have the same anchor, in both languages, and the only code span is the address",
        (id, rule, first, second) => {
            for (const locale of LOCALES) {
                const a = observationOf(rule, first, locale);
                const b = observationOf(rule, second, locale);

                expect(a).not.toBe(b);
                expect(anchorOf(id, a)).toBe(`${id}|${ORIGIN}/`);
                expect(anchorOf(id, b)).toBe(anchorOf(id, a));
            }
        },
    );

    it("writes decimals with a comma in German and a point in English", () => {
        expect(observationOf(performanceLcpSlow, { lcp: 3100 }, "de")).toContain("nach 3,1 Sekunden");
        expect(observationOf(performanceLcpSlow, { lcp: 3100 }, "en")).toContain("after 3.1 seconds");
        expect(observationOf(performanceClsHigh, { cls: 0.14 }, "de")).toContain("0,140");
        expect(observationOf(performanceClsHigh, { cls: 0.14 }, "en")).toContain("0.140");
    });

    it("names the largest element in plain text", () => {
        expect(observationOf(performanceLcpSlow, { lcp: 3100, lcpElement: "img (a.jpg)" }, "en")).toContain("The largest content is: img (a.jpg).");
        expect(observationOf(performanceLcpSlow, { lcp: 3100, lcpElement: "" }, "de")).toContain("Der größte Inhalt ist: unbekannt.");
    });

    it("notes, once per measured page, the frames the measurement did not load, and says nothing for a page without any", () => {
        const framed = { ...measured({}, "/map"), frames: { count: 2, hosts: ["maps.example.test", "video.example.test"] } };
        const scan = scanOf(measured(), framed, { reason: "timeout", role: "pinned", state: "not-measured", url: `${ORIGIN}/x` });
        const results = performanceFramesNotLoaded.evaluate(scan);

        expect(results).toStrictEqual([
            { state: "not-tested", values: { count: 2, hosts: "maps.example.test, video.example.test", reason: "method-note", url: `${ORIGIN}/map` } },
        ]);

        for (const locale of LOCALES) {
            const [finding] = runRules([performanceFramesNotLoaded], scan);
            const text = formatMessage(performanceFramesNotLoaded.messages[locale].observation, finding?.values ?? {})
                .map((segment) => segment.value)
                .join("");

            expect(text, locale).toContain("(2)");
            expect(text, locale).toContain("maps.example.test");
            expect(text, locale).toContain(`${ORIGIN}/map`);
        }

        expect(performanceFramesNotLoaded.evaluate(scanOf(measured()))).toStrictEqual([]);
    });

    it("notes a page whose requests or hosts went past what the measurement keeps, once, and says nothing for a page that did not", () => {
        const capped = { ...measured({}, "/many"), isCapped: true };
        const scan = scanOf(measured(), capped);

        expect(performanceMeasurementCapped.evaluate(scan)).toStrictEqual([{ state: "not-tested", values: { reason: "method-note", url: `${ORIGIN}/many` } }]);
        expect(performanceMeasurementCapped.evaluate(scanOf(measured()))).toStrictEqual([]);

        for (const locale of LOCALES) {
            const [finding] = runRules([performanceMeasurementCapped], scan);

            expect(
                formatMessage(performanceMeasurementCapped.messages[locale].observation, finding?.values ?? {})
                    .map((segment) => segment.value)
                    .join(""),
                locale,
            ).toContain(`${ORIGIN}/many`);
        }
    });

    it("has a complete catalog and a fix recipe for every rule", () => {
        const sample = {
            count: 2,
            element: "h1",
            elementDe: "h1",
            hosts: "maps.example.test",
            imageMegabytes: "1.0",
            imageMegabytesDe: "1,0",
            limit: 100,
            megabytes: "4.0",
            megabytesDe: "4,0",
            milliseconds: 300,
            name: "a.jpg",
            reason: "timeout",
            seconds: "3.1",
            secondsDe: "3,1",
            shift: "0.140",
            shiftDe: "0,140",
            sizeKb: 293,
            status: 404,
            url: `${ORIGIN}/`,
        };

        for (const rule of performanceRules) {
            expect(catalogProblems(rule, [sample])).toStrictEqual([]);
            expect(rule.fix?.requiresHumanReview).not.toBe(true);
        }

        expect(performancePageNotMeasured.severity).toBe("low");
        expect(goodMetrics().lcp).toBeDefined();
    });
});
