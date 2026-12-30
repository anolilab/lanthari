import { describe, expect, it } from "vitest";

import { redirectOf } from "../../lunora/lib/moved-addresses";
import { pagePath, pageTwinPath } from "../../src/lib/pages/entries";
import { localeOfPublicPath } from "../../src/lib/sections";

const ask = (path: string, headers: Record<string, string> = {}, method = "GET"): [status: number, location: string | null] | undefined => {
    const response = redirectOf(new Request(`https://service.test${path}`, { headers, method }));

    return response === undefined ? undefined : [response.status, response.headers.get("location")];
};

describe("the old addresses of the English pages", () => {
    it.each([
        ["/checks", "/en/checks"],
        ["/checks/accessibility", "/en/checks/accessibility"],
        ["/compare/cookiebot?utm_source=x", "/en/compare/cookiebot?utm_source=x"],
        ["/agents/api", "/en/agents/api"],
        ["/agents.md", "/en/agents.md"],
        ["/integrations", "/en/integrations"],
        ["/support/", "/en/support/"],
        ["/privacy/en", "/en/privacy"],
        ["/terms/en/", "/en/terms"],
    ])("sends %s to %s for good, and that is an English page", (from, to) => {
        expect(ask(from)).toStrictEqual([301, to]);
        expect(localeOfPublicPath(new URL(to, "https://service.test").pathname)).toBe("en");
    });

    it("leaves every other address alone, the new ones included", () => {
        for (const path of ["/check", "/check/token", "/checksum", "/en/checks", "/en/agents.md", "/privacy", "/terms", "/api/v1/agents", "/ki-agenten", "/supporters"]) {
            expect(ask(path), path).toBeUndefined();
        }

        expect(ask("/checks", {}, "POST")).toBeUndefined();
    });
});

describe("the bare domain", () => {
    it("goes to the English start page only for a visitor who picked English", () => {
        expect(ask("/?ref=a", { cookie: "a=b; locale=en" })).toStrictEqual([302, "/en?ref=a"]);
        expect(ask("/", { cookie: "locale=de" })).toBeUndefined();
        expect(ask("/", { "accept-language": "en-GB" })).toBeUndefined();
        expect(ask("/check", { cookie: "locale=en" })).toBeUndefined();
    });
});

describe("the pages with an address per language", () => {
    it("are at the plain address in German and under /en in English", () => {
        expect(pagePath("de", "home")).toBe("/");
        expect(pagePath("en", "home")).toBe("/en");
        expect(pagePath("en", "ruleset-changes")).toBe("/en/ruleset-changes");
        expect(pageTwinPath("/en/", "de")).toBe("/");
        expect(pageTwinPath("/example-report", "en")).toBe("/en/example-report");
        expect(pageTwinPath("/check/token", "en")).toBeUndefined();
    });
});
