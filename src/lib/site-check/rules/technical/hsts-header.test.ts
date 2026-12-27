import { describe, expect, it } from "vitest";

import { parseHsts, unmetRequirements } from "@/lib/site-check/rules/technical/hsts-header";

describe("parseHsts", () => {
    it("reads directives without regard to case, spacing and trailing semicolons", () => {
        expect(parseHsts("  Max-Age = 63072000 ;INCLUDESUBDOMAINS;  Preload ; ")).toStrictEqual({ includeSubDomains: true, maxAge: 63_072_000, preload: true });
    });

    it("accepts a quoted max-age", () => {
        expect(parseHsts('max-age="31536000"; includeSubDomains').maxAge).toBe(31_536_000);
    });

    it("takes the first header field when repeated headers arrive joined", () => {
        expect(parseHsts("max-age=10, max-age=31536000; includeSubDomains; preload")).toStrictEqual({ includeSubDomains: false, maxAge: 10, preload: false });
    });

    it("gives no max-age for a negative, fractional, empty, non-numeric or repeated value", () => {
        for (const value of ["max-age=-5", "max-age=1.5", "max-age=", "max-age=abc", "max-age=1e9", "max-age=10; max-age=31536000", "includeSubDomains"]) {
            expect(parseHsts(value).maxAge, value).toBeUndefined();
        }
    });

    it("matches directive names whole", () => {
        expect(parseHsts("max-age=31536000; xincludeSubDomains; preloaded; x-preload")).toStrictEqual({
            includeSubDomains: false,
            maxAge: 31_536_000,
            preload: false,
        });
    });
});

describe("unmetRequirements", () => {
    it("names what is missing or too small", () => {
        expect(unmetRequirements(parseHsts("max-age=31535999"))).toStrictEqual(["includeSubDomains", "max-age"]);
        expect(unmetRequirements(parseHsts("max-age=31536000"))).toStrictEqual(["includeSubDomains"]);
        expect(unmetRequirements(parseHsts("includeSubDomains"))).toStrictEqual(["max-age"]);
        expect(unmetRequirements(parseHsts("max-age=31536000; includeSubDomains"))).toStrictEqual([]);
    });
});
