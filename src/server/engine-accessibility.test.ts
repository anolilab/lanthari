import { describe, expect, it } from "vitest";

import { MAX_TABS } from "@/lib/site-check/a11y/types";
import { parseBatchInput, screenshotsOf, tabsOf } from "@/server/engine-accessibility";
import { parseInput } from "@/server/engine-server";

/** `tabs` and `screenshots` of a request mean the same on `POST /check` and `POST /accessibility`: one reading each, so the two routes refuse the same values. */

describe(tabsOf, () => {
    it("takes a whole number from 1 to the most tabs, and none sent as none", () => {
        expect(tabsOf(undefined)).toBeUndefined();

        for (const tabs of Array.from({ length: MAX_TABS }, (_value, index) => index + 1)) {
            expect(tabsOf(tabs)).toBe(tabs);
        }
    });

    it.each([0, -1, MAX_TABS + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60, "2", null, true, {}, [2]])("refuses %j", (value) => {
        expect(tabsOf(value)).toBe("invalid");
    });
});

describe(screenshotsOf, () => {
    it("takes only `true` as a request for pictures, and `false` and none as none", () => {
        expect(screenshotsOf(true)).toBe(true);
        expect(screenshotsOf(false)).toBeUndefined();
        expect(screenshotsOf(undefined)).toBeUndefined();
    });

    it.each(["true", 1, 0, null, {}, ["x"]])("refuses %j", (value) => {
        expect(screenshotsOf(value)).toBe("invalid");
    });
});

describe("the same values on both routes", () => {
    const batch = { origin: "https://example.test", pages: ["https://example.test/a"] };
    const check = { locale: "de", url: "https://example.test" };

    it.each([
        ["tabs", 0],
        ["tabs", MAX_TABS + 1],
        ["tabs", "2"],
        ["tabs", 1.5],
        ["screenshots", "true"],
        ["screenshots", 1],
        ["screenshots", null],
    ])("refuse %s of %j", (key, value) => {
        expect(parseBatchInput({ ...batch, [key]: value })).toBeUndefined();
        expect(parseInput({ ...check, [key]: value })).toBeUndefined();
    });

    it("take what the service sends, and read `false` as none", () => {
        expect(parseBatchInput({ ...batch, screenshots: true, tabs: 3 })).toStrictEqual({ ...batch, screenshots: true, tabs: 3 });
        expect(parseBatchInput({ ...batch, screenshots: false })).toStrictEqual(batch);
        expect(parseInput({ ...check, screenshots: true, tabs: 3 })).toMatchObject({ screenshots: true, tabs: 3 });
        expect(parseInput({ ...check, screenshots: false })).not.toHaveProperty("screenshots");
    });
});
