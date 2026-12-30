import { describe, expect, it } from "vitest";

import performanceScanFromTicket from "@/lib/site-check/performance/from-ticket";
import { sealPerformanceTicket } from "@/lib/site-check/performance/ticket";
import { measured, ORIGIN, scanOf } from "@/lib/site-check/rules/performance/fixtures";
import performanceRules from "@/lib/site-check/rules/performance/registry";
import { runRules } from "@/lib/site-check/rules/run-rules";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const LANDED = `${ORIGIN}/`;
const sample = scanOf(measured({ lcp: 5000 }));

describe("the page speed measurement from a ticket", () => {
    it("opens a ticket made for this site", () => {
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, sample) ?? "";

        expect(performanceScanFromTicket(SECRET, ORIGIN, { performance: ticket }, LANDED).pages).toHaveLength(1);
    });

    it("says why there is none: the reason the page named, else no browser", () => {
        expect(performanceScanFromTicket(SECRET, ORIGIN, {}, LANDED, { performance: "busy" }).notRun).toBe("busy");
        expect(performanceScanFromTicket(SECRET, ORIGIN, {}, LANDED, { performance: "too-large" }).notRun).toBe("too-large");
        expect(performanceScanFromTicket(SECRET, ORIGIN, {}, LANDED).notRun).toBe("browser-unavailable");
    });

    it("keeps no browser for a ticket that was sent but does not open, whatever reason came with it, and for a secret that is too short", () => {
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, sample) ?? "";

        expect(performanceScanFromTicket(SECRET, ORIGIN, { performance: "not-a-ticket" }, LANDED, { performance: "busy" }).notRun).toBe("browser-unavailable");
        expect(performanceScanFromTicket("x".repeat(31), ORIGIN, { performance: ticket }, LANDED).notRun).toBe("browser-unavailable");
        expect(performanceScanFromTicket(undefined, ORIGIN, { performance: ticket }, LANDED).notRun).toBe("browser-unavailable");
    });

    it("does not use a measurement that has no start page, nor one whose start page is on another site", () => {
        const noStart = sealPerformanceTicket(SECRET, ORIGIN, scanOf(measured({}, "/a", "pinned"))) ?? "";
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, sample) ?? "";

        expect(performanceScanFromTicket(SECRET, ORIGIN, { performance: noStart }, LANDED).notRun).toBe("browser-unavailable");
        expect(performanceScanFromTicket(SECRET, ORIGIN, { performance: ticket }, "https://other-site.test/").notRun).toBe("site-differs");
    });

    it("reports a missing measurement as not tested and a slow page as a finding", () => {
        const none = runRules(performanceRules, performanceScanFromTicket(SECRET, ORIGIN, {}, LANDED));
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, sample) ?? "";
        const slow = runRules(performanceRules, performanceScanFromTicket(SECRET, ORIGIN, { performance: ticket }, LANDED));

        expect(none.map((finding) => [finding.ruleId, finding.state])).toStrictEqual([["performance-page-not-measured", "not-tested"]]);
        expect(slow.map((finding) => [finding.ruleId, finding.state, finding.severity])).toStrictEqual([["performance-lcp-slow", "found", "high"]]);
    });
});
