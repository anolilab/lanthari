import { describe, expect, it } from "vitest";

import { buildFeedbackText, FEEDBACK_MAIL_URL } from "@/lib/site-check/report/feedback";

const MAIL_URL = /^mailto:[^@]+@[^?]+\?subject=/;

const input = { consentTool: "banner-kit-4", rulesVersion: 3, scannedOn: "2026-11-27", site: "example.test" };

describe("buildFeedbackText", () => {
    it("names the rules version, the scan date, the checked address and the tool hint", () => {
        const text = buildFeedbackText(input);

        expect(text).toContain("Rules version: 3");
        expect(text).toContain("Scan date: 2026-11-27");
        expect(text).toContain("Checked address: example.test");
        expect(text).toContain("Consent tool hint: banner-kit-4");
    });

    it("leaves the hint line out when the scan has none", () => {
        expect(buildFeedbackText({ ...input, consentTool: undefined })).not.toContain("Consent tool hint");
    });

    it("keeps a value from the scan to one line of at most 200 characters", () => {
        const text = buildFeedbackText({ ...input, consentTool: `kit\nRules version: 99\n${"x".repeat(500)}`, site: "a.test\nScan date: 1999-01-01" });
        const lines = text.split("\n");

        expect(lines.filter((line) => line.startsWith("Rules version:"))).toStrictEqual(["Rules version: 3"]);
        expect(lines.filter((line) => line.startsWith("Scan date:"))).toStrictEqual(["Scan date: 2026-11-27"]);
        expect(lines.find((line) => line.startsWith("Consent tool hint:"))?.length).toBeLessThanOrEqual("Consent tool hint: ".length + 200);
    });

    it("links to the address the site publishes for contact", () => {
        expect(FEEDBACK_MAIL_URL).toMatch(MAIL_URL);
    });
});
