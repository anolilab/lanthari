import { describe, expect, it } from "vitest";

import { engineUrlRefusal, measurementOf, tableOf } from "../../scripts/engine-measure-table";

/** What an engine answers in `diagnostics`, as a fixed fixture: one warm run of a site that is no shop. */
const diagnostics = (consentMs: number, headroomMs: number) => {
    return {
        consent: {
            accept: { budgetMs: 27_000, durationMs: consentMs + 1000, isShortened: false, startMs: 20_000, waitsCutShort: 0 },
            gpc: { budgetMs: 15_500, durationMs: consentMs, isShortened: true, startMs: 30_000, waitsCutShort: 1 },
            none: { budgetMs: 27_000, durationMs: consentMs, isShortened: false, startMs: 0, waitsCutShort: 0 },
            reject: { budgetMs: 27_000, durationMs: consentMs + 2000, isShortened: false, startMs: 10_000, waitsCutShort: 0 },
        },
        headroomMs,
        reasons: { "not-applicable": { "no-shop": 26, "no-wordpress": 2 }, "not-tested": { "(no-code)": 2 } },
        timeline: [
            { endMs: 22_000, phase: "accessibility", startMs: 0 },
            { endMs: 52_000, phase: "browser-steps", startMs: 0 },
            { endMs: 52_000, phase: "page-speed", startMs: 44_500 },
            { endMs: 57_000, phase: "after-browser", startMs: 52_000 },
        ],
        totalMs: 120_000 - headroomMs,
    };
};

describe(engineUrlRefusal, () => {
    it("refuses an engine address that is not set, and says which variable to set", () => {
        expect(engineUrlRefusal(undefined)).toContain("ENGINE_URL");
        expect(engineUrlRefusal("")).toContain("ENGINE_URL");
    });

    it("refuses an address that is not one, and the port of the app's development server", () => {
        expect(engineUrlRefusal("not a url")).toContain("ENGINE_URL");
        expect(engineUrlRefusal("http://localhost:5173")).toContain("5173");
        expect(engineUrlRefusal("http://127.0.0.1:5173/")).toContain("5173");
    });

    it("takes an engine that was named, the engine's own default port included", () => {
        expect(engineUrlRefusal("http://127.0.0.1:8090")).toBeUndefined();
        expect(engineUrlRefusal("https://engine.example.test")).toBeUndefined();
    });
});

describe(measurementOf, () => {
    it("reads the figures a table needs from the diagnostics of one run", () => {
        expect(measurementOf(diagnostics(10_000, 64_000))).toStrictEqual({
            accept: 11_000,
            accessibilityMs: 22_000,
            afterBrowserMs: 5000,
            gpc: 10_000,
            headroomMs: 64_000,
            none: 10_000,
            pageSpeedMs: 7500,
            reasons: { "not-applicable:no-shop": 26, "not-applicable:no-wordpress": 2, "not-tested:(no-code)": 2 },
            reject: 12_000,
            totalMs: 56_000,
        });
    });

    it("is undefined for an answer without diagnostics, such as an engine from before them", () => {
        expect(measurementOf(undefined)).toBeUndefined();
        expect(measurementOf({ totalMs: "x" })).toBeUndefined();
    });
});

describe(tableOf, () => {
    const runs = [diagnostics(10_000, 64_000), diagnostics(10_400, 62_000), diagnostics(13_000, 55_000)].map((entry) => measurementOf(entry)!);

    it("prints a row per run, then the median, the smallest and the largest, in seconds", () => {
        const lines = tableOf(runs).split("\n");
        const row = (label: string): string[] => (lines.find((line) => line.startsWith(label)) ?? "").split(/\s{2,}/);

        expect(lines[0]).toMatch(/^run\s+total\s+none\s+reject\s+accept\s+gpc\s+a11y\s+speed\s+after\s+headroom/);
        expect(row("median")).toStrictEqual(["median", "58.0", "10.4", "12.4", "11.4", "10.4", "22.0", "7.5", "5.0", "62.0"]);
        expect(row("min")).toStrictEqual(["min", "56.0", "10.0", "12.0", "11.0", "10.0", "22.0", "7.5", "5.0", "55.0"]);
        expect(row("max")).toStrictEqual(["max", "65.0", "13.0", "15.0", "14.0", "13.0", "22.0", "7.5", "5.0", "64.0"]);
    });

    it("lists the reason tally once, as the most of any run, with not-applicable apart from not-tested", () => {
        const text = tableOf(runs);

        expect(text).toContain("not-applicable:no-shop  26");
        expect(text).toContain("not-tested:(no-code)  2");
    });
});
