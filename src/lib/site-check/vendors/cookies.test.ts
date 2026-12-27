import { describe, expect, it } from "vitest";

import cookieData from "@/lib/site-check/data/cookies.generated.json" with { type: "json" };
import { classifyCookie } from "@/lib/site-check/vendors/cookies";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SEPARATOR_END = /[_-]$/;

describe("classifyCookie", () => {
    it("finds an exact name with its category, vendor and source note", () => {
        const result = classifyCookie("_ga");

        expect(result).toMatchObject({ category: "Analytics", match: "exact", vendor: "Google" });
        expect(result?.candidates.length).toBeGreaterThan(0);
        expect(result?.source).toContain("Open Cookie Database");
        expect(result?.source).toContain("Apache-2.0");
    });

    it("matches a wildcard pattern as a prefix", () => {
        const result = classifyCookie("_ga_ABC123XYZ");

        expect(result).toMatchObject({ category: "Analytics", match: "prefix", pattern: "_ga_", vendor: "Google" });
    });

    it("prefers an exact entry over a wildcard pattern", () => {
        expect(classifyCookie("_ga")?.match).toBe("exact");
    });

    it("returns undefined for an unknown name", () => {
        expect(classifyCookie("zz-no-such-cookie-name")).toBeUndefined();
        expect(classifyCookie("")).toBeUndefined();
    });

    it("is case-sensitive like cookie names", () => {
        expect(classifyCookie("_GA")).toBeUndefined();
    });

    it("does not guess when two vendors disagree about a name", () => {
        const result = classifyCookie("token");

        expect(result?.category).toBeUndefined();
        expect(result?.vendor).toBeUndefined();
        expect(result?.candidates.map((candidate) => candidate.category)).toStrictEqual(expect.arrayContaining(["Functional", "Marketing"]));
    });

    it("skips short wildcard patterns that would match unrelated names", () => {
        const shortPatterns = cookieData.entries.filter((entry) => "wildcard" in entry && entry.name.length < 3).map((entry) => entry.name);

        expect(shortPatterns.length).toBeGreaterThan(0);

        for (const pattern of shortPatterns) {
            const probe = `${pattern}-zz-no-such-cookie`;

            expect(classifyCookie(probe)?.pattern, probe).not.toBe(pattern);
        }
    });

    it("uses the longest matching wildcard pattern", () => {
        const patterns = cookieData.entries.filter((entry) => "wildcard" in entry).map((entry) => entry.name);
        const usable = patterns.filter((pattern) => pattern.length >= 4 || (pattern.length === 3 && SEPARATOR_END.test(pattern)));
        const [pair] = usable.flatMap((outer) =>
            usable
                .filter((inner) => inner !== outer && inner.startsWith(outer))
                .map((inner) => {
                    return { inner, outer };
                }),
        );

        expect(pair).toBeDefined();
        expect(classifyCookie(`${pair?.inner ?? ""}zz`)?.pattern).toBe(pair?.inner);
    });
});

describe("cookies.generated.json", () => {
    it("stays small and carries its source", () => {
        expect(JSON.stringify(cookieData).length).toBeLessThan(400_000);
        expect(cookieData.source).toContain("Open-Cookie-Database");
        expect(cookieData.licence).toContain("LICENSE");
        expect(cookieData.retrievedOn).toMatch(ISO_DATE);
        expect(cookieData.entries.length).toBeGreaterThan(2000);
    });

    it("only has the fields the classifier uses", () => {
        for (const entry of cookieData.entries) {
            expect(
                Object.keys(entry).every((key) => ["category", "name", "retention", "vendor", "wildcard"].includes(key)),
                entry.name,
            ).toBe(true);
        }
    });
});
