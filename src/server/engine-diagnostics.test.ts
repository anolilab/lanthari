import { describe, expect, it } from "vitest";

import { createTimeline } from "@/lib/site-check/timeline";
import { buildCheckDiagnostics, checkLogLineOf, reasonTallyOf } from "@/server/engine-diagnostics";

const LIMITS = { AFTER_BROWSER_RESERVE_MS: 53_000, CHECK_LIMIT_MS: 120_000, CONSENT_WINDOW_MS: 89_500, MIN_STATE_MS: 10_000, STATE_BUDGET_MS: 27_000 };

describe(reasonTallyOf, () => {
    it("counts not-applicable and not-tested apart, by reason code, and a rule without a code under its own key", () => {
        const report = {
            notTested: [
                { reasonCode: "no-shop", ruleId: "shop-a", state: "not-applicable" },
                { reasonCode: "no-shop", ruleId: "shop-b", state: "not-applicable" },
                { reasonCode: "no-wordpress", ruleId: "tech-a", state: "not-applicable" },
                { reasonCode: null, ruleId: "a11y-coverage", state: "not-tested" },
                { reasonCode: null, ruleId: "a11y-closed-regions", state: "not-tested" },
                { reasonCode: "deadline", ruleId: "consent-a", state: "not-tested" },
            ],
        };

        expect(reasonTallyOf(report)).toStrictEqual({
            "not-applicable": { "no-shop": 2, "no-wordpress": 1 },
            "not-tested": { "(no-code)": 2, deadline: 1 },
        });
    });

    it("is empty for a report without rows, and for a value that is no report", () => {
        expect(reasonTallyOf({ notTested: [] })).toStrictEqual({});
        expect(reasonTallyOf("nothing")).toStrictEqual({});
        expect(reasonTallyOf({ notTested: [{ ruleId: "x" }, null] })).toStrictEqual({});
    });
});

describe(buildCheckDiagnostics, () => {
    it("holds every key: the limits, the timeline, the four states, the counts, the memory, the reasons and the share of the limit used", () => {
        let time = 0;
        const timeline = createTimeline({ now: () => time, rss: () => 1000 });

        timeline.note("consent:none", { budgetMs: 27_000, isShortened: false, offsetMs: 0 });
        timeline.note("consent:reject", { budgetMs: 10_500, isShortened: true, offsetMs: 79_000 });
        timeline.note("consent:accept", { budgetMs: 0, offsetMs: 80_000, skipped: "deadline" });
        timeline.count("wait-cut:reject", 2);
        time = 12_000;

        const diagnostics = buildCheckDiagnostics(timeline.read(), LIMITS, { notTested: [{ reasonCode: null, state: "not-tested" }] });

        expect(diagnostics).toMatchObject({
            consent: {
                accept: { budgetMs: 0, skipped: "deadline", waitsCutShort: 0 },
                gpc: { skipped: "not-started", waitsCutShort: 0 },
                none: { budgetMs: 27_000, isShortened: false, waitsCutShort: 0 },
                reject: { budgetMs: 10_500, isShortened: true, waitsCutShort: 2 },
            },
            counts: { "wait-cut:reject": 2 },
            limits: LIMITS,
            memory: { maxRssBytes: 1000, startRssBytes: 1000 },
            reasons: { "not-tested": { "(no-code)": 1 } },
            timeline: [],
            totalMs: 12_000,
            usedShareOfLimit: 0.1,
        });
        expect(diagnostics.headroomMs).toBe(108_000);
    });
});

describe(checkLogLineOf, () => {
    const diagnostics = {
        counts: {},
        memory: { maxRssBytes: 1, startRssBytes: 1 },
        reasons: { "not-applicable": { "no-shop": 26 }, "not-tested": { deadline: 2, "not-started": 1 } },
        timeline: [
            { endMs: 300, phase: "browser-launch", startMs: 100 },
            { endMs: 900, phase: "browser-launch", startMs: 800 },
            { endMs: 5000, phase: "consent", startMs: 100 },
            { endMs: 6000, phase: "page-speed", startMs: 900 },
        ],
        totalMs: 6000,
    };

    it("is one JSON line with the route, the host alone, the total, the phases summed by name, the launches and the reasons", () => {
        const line = checkLogLineOf("check", "https://www.example.de/privacy?a=b", 6100, diagnostics);

        expect(line).not.toContain("\n");
        expect(JSON.parse(line)).toStrictEqual({
            event: "engine.check",
            host: "www.example.de",
            launches: 2,
            ms: 6100,
            outcome: "ok",
            phasesMs: { "browser-launch": 300, consent: 4900, "page-speed": 5100 },
            reasons: diagnostics.reasons,
        });
        expect(line).not.toContain("privacy");
        expect(line).not.toContain("a=b");
    });

    it("has no reasons for a batch, and does not fail on an address that is none", () => {
        const { reasons: _reasons, ...batch } = diagnostics;

        expect(JSON.parse(checkLogLineOf("accessibility", "https://example.de", 10, batch))).toMatchObject({
            event: "engine.accessibility",
            host: "example.de",
        });
        expect(JSON.parse(checkLogLineOf("accessibility", "https://example.de", 10, batch))).not.toHaveProperty("reasons");
        expect(JSON.parse(checkLogLineOf("check", "not an address", 10, diagnostics))).toMatchObject({ host: "(invalid)" });
    });
});
