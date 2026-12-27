import { describe, expect, it, vi } from "vitest";

import accessibilityScanFromTicket from "@/lib/site-check/a11y/from-ticket";
import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import { sealAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { ORIGIN, pass, result, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import { runRules } from "@/lib/site-check/rules/run-rules";

// The request that judges a scan must not load the library that makes one: if anything on this path imports it, the file fails.
// eslint-disable-next-line no-restricted-syntax -- the mock is the assertion: it forbids a module instead of replacing one with a stand-in.
vi.mock(import("axe-core"), () => {
    throw new Error("axe-core was loaded on the judging path");
});

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const LANDED = `${ORIGIN}/`;
const withViolation = scan([scanned("/", "start", { baseline: pass({ violations: [result("image-alt", "critical")] }) })]);

/** Findings of the accessibility rules for a scan, as rule id and state. */
const outcome = (value: AccessibilityScan) => runRules(accessibilityRules, value).map((finding) => [finding.ruleId, finding.state]);

describe("the accessibility scan from a ticket", () => {
    it("opens a ticket made for this site", () => {
        const ticket = sealAccessibilityTicket(SECRET, ORIGIN, withViolation) ?? "";

        expect(accessibilityScanFromTicket(SECRET, ORIGIN, { accessibility: ticket }, LANDED).pages).toHaveLength(1);
    });

    it("says why there is none: the reason the page named, else no browser", () => {
        expect(accessibilityScanFromTicket(SECRET, ORIGIN, {}, LANDED, { accessibility: "busy" }).notRun).toBe("busy");
        expect(accessibilityScanFromTicket(SECRET, ORIGIN, {}, LANDED, { accessibility: "too-large" }).notRun).toBe("too-large");
        expect(accessibilityScanFromTicket(SECRET, ORIGIN, {}, LANDED).notRun).toBe("browser-unavailable");
    });

    it("keeps no browser for a ticket that was sent but does not open, whatever reason came with it, and for a secret that is too short", () => {
        const ticket = sealAccessibilityTicket(SECRET, ORIGIN, withViolation) ?? "";

        expect(accessibilityScanFromTicket(SECRET, ORIGIN, { accessibility: "not-a-ticket" }, LANDED, { accessibility: "busy" }).notRun).toBe(
            "browser-unavailable",
        );
        expect(accessibilityScanFromTicket("x".repeat(31), ORIGIN, { accessibility: ticket }, LANDED).notRun).toBe("browser-unavailable");
        expect(accessibilityScanFromTicket(undefined, ORIGIN, { accessibility: ticket }, LANDED).notRun).toBe("browser-unavailable");
    });

    it("does not use a scan that has no start page", () => {
        const ticket = sealAccessibilityTicket(SECRET, ORIGIN, scan([scanned("/impressum", "legal")])) ?? "";

        expect(accessibilityScanFromTicket(SECRET, ORIGIN, { accessibility: ticket }, LANDED).notRun).toBe("browser-unavailable");
    });
});

describe("the site the browser landed on", () => {
    const ticket = sealAccessibilityTicket(SECRET, ORIGIN, withViolation) ?? "";

    it("uses the scan when the loader landed on the same site, also on another host of it", () => {
        expect(outcome(accessibilityScanFromTicket(SECRET, ORIGIN, { accessibility: ticket }, LANDED))).toContainEqual(["a11y-violation", "found"]);
        expect(accessibilityScanFromTicket(SECRET, ORIGIN, { accessibility: ticket }, "https://www.example.test/start").notRun).toBeUndefined();
    });

    it("does not use the scan when the loader landed on another site, and says so", () => {
        const opened = accessibilityScanFromTicket(SECRET, ORIGIN, { accessibility: ticket }, "https://other.test/");

        expect(opened.notRun).toBe("site-differs");
        expect(opened.pages).toStrictEqual([]);
        // Without the check the violations of the other site would be reported as findings of this one.
        expect(outcome(opened)).not.toContainEqual(["a11y-violation", "found"]);
        expect(outcome(opened)).toContainEqual(["a11y-page-not-scanned", "not-tested"]);
    });
});

describe("a scan that did not come", () => {
    it("reports not tested with the reason, never a clean run and never a finding about the information page", () => {
        const missing = missingAccessibilityScan("browser-unavailable");
        const findings = runRules(accessibilityRules, missing);

        expect(missing.pages).toStrictEqual([]);
        expect(missing.rules.length).toBeGreaterThan(50);
        expect(findings.map((finding) => finding.state)).not.toContain("found");
        expect(findings.map((finding) => finding.state)).not.toContain("not-found-by-text-search");
        expect(findings.find((finding) => finding.ruleId === "a11y-page-not-scanned")).toMatchObject({
            state: "not-tested",
            values: { reason: "browser-unavailable" },
        });
        expect(findings.map((finding) => finding.ruleId)).toContain("a11y-coverage");
    });
});
