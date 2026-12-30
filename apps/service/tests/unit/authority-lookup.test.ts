import { describe, expect, it } from "vitest";

import { AUTHORITIES, FEDERAL_AUTHORITY, lookupAuthority } from "../../src/content/supervisory-authorities";

describe("lookupAuthority", () => {
    it("maps a postal code prefix to the state authority", () => {
        expect(lookupAuthority("10115").authorities.map((entry) => entry.id)).toStrictEqual(["be"]);
        expect(lookupAuthority("01067").authorities.map((entry) => entry.id)).toStrictEqual(["sn"]);
    });

    it("names every possible state for an ambiguous prefix and nothing for an unknown one", () => {
        expect(lookupAuthority("14467").authorities.map((entry) => entry.id)).toStrictEqual(["be", "bb"]);
        expect(lookupAuthority("00000")).toStrictEqual({ authorities: [], input: "plz" });
    });

    it("finds a city with or without umlauts and ignores case", () => {
        expect(lookupAuthority("Köln").authorities.map((entry) => entry.id)).toStrictEqual(["nw"]);
        expect(lookupAuthority("Koeln").authorities.map((entry) => entry.id)).toStrictEqual(["nw"]);
        expect(lookupAuthority("  muenchen ").authorities.map((entry) => entry.id)).toStrictEqual(["by"]);
        expect(lookupAuthority("Mülheim").authorities.map((entry) => entry.id)).toStrictEqual(["nw"]);
    });

    it("names candidates for prefixes that cross a state border", () => {
        expect(lookupAuthority("57072").authorities.map((entry) => entry.id)).toStrictEqual(["rp", "nw"]);
        expect(lookupAuthority("88131").authorities.map((entry) => entry.id)).toStrictEqual(["bw", "by"]);
    });

    it("returns no match for unknown input and lists only official https sites", () => {
        expect(lookupAuthority("Atlantis")).toStrictEqual({ authorities: [], input: "none" });
        expect(lookupAuthority("   ")).toStrictEqual({ authorities: [], input: "none" });
        expect(AUTHORITIES.every((entry) => entry.website.startsWith("https://"))).toBe(true);
        expect(FEDERAL_AUTHORITY.website.startsWith("https://")).toBe(true);
    });
});
