import { describe, expect, it } from "vitest";

import { notRunReason, REASONS, UNKNOWN } from "@/lib/site-check/report/not-run";

const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;

describe("not-run reasons", () => {
    const texts = [...Object.values(REASONS), UNKNOWN];

    it("has a text in both languages for every code", () => {
        for (const entry of texts) {
            expect(entry.de.length).toBeGreaterThan(0);
            expect(entry.en.length).toBeGreaterThan(0);
        }
    });

    it("keeps the German rules: neutral address, no semicolon, no straight quote, no placeholder", () => {
        for (const { de } of texts) {
            expect(de).not.toMatch(FORMAL_ADDRESS);
            expect(de).not.toContain(";");
            expect(de).not.toContain('"');
            expect(de).not.toContain("{");
        }
    });

    it("covers every code the search and technical rules use", () => {
        for (const code of [
            "banner-not-recognised",
            "banner-wait-skipped",
            "blocked",
            "browser-unavailable",
            "button-missing",
            "deadline",
            "error",
            "malformed",
            "method-note",
            "no-checkout",
            "no-checkout-capture",
            "no-legal-page",
            "no-shop",
            "no-sitemap",
            "no-wordpress",
            "not-a-statement",
            "other-site",
            "redirects",
            "sitemap-cap",
            "start-page",
            "statement-as-document",
            "timeout",
            "truncated",
        ]) {
            expect(Object.keys(REASONS)).toContain(code);
        }
    });

    it("names the host an address leads to, when the result has it, and has a text without one", () => {
        expect(notRunReason("other-site", "de", { host: "signin.other.test" })).toContain("(signin.other.test)");
        expect(notRunReason("other-site", "en", { host: "signin.other.test" })).toContain("(signin.other.test)");
        expect(notRunReason("other-site", "de")).toBe(REASONS["other-site"].de);
        expect(notRunReason("other-site", "en", { host: "" })).toBe(REASONS["other-site"].en);
        expect(notRunReason("other-site", "de", { host: "signin.other.test" })).not.toMatch(FORMAL_ADDRESS);
        expect(notRunReason("other-site", "de", { host: "signin.other.test" })).not.toContain(";");
    });

    it("answers a code it does not know with a general text", () => {
        expect(notRunReason("something-new", "en")).toBe(UNKNOWN.en);
        expect(notRunReason("timeout", "de")).toBe(REASONS.timeout.de);
    });
});
