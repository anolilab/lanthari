import { describe, expect, it } from "vitest";

import { FUNCTIONAL_STORAGE, isFunctionalStorageName } from "@/lib/site-check/data/functional-storage";

describe("functional storage names", () => {
    it("matches the router's scroll restoration key in any version of the scheme", () => {
        expect(isFunctionalStorageName("tsr-scroll-restoration-v1_3")).toBe(true);
        expect(isFunctionalStorageName("tsr-scroll-restoration-v2")).toBe(true);
    });

    it("does not match a look-alike or an unrelated name", () => {
        expect(isFunctionalStorageName("scroll-restoration")).toBe(false);
        expect(isFunctionalStorageName("_ga")).toBe(false);
        expect(isFunctionalStorageName("")).toBe(false);
    });

    it("names its source for every entry", () => {
        expect(FUNCTIONAL_STORAGE.every((entry) => entry.source.length > 20)).toBe(true);
    });
});
