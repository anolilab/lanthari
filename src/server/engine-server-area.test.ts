import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { parseInput } from "@/server/engine-server";

const body = (extra: Record<string, unknown> = {}) => {
    return { locale: "de", url: "https://example.test", ...extra };
};

describe("the legal area of a check request", () => {
    it("is Germany in the input when the request has none, so a request from an older service is checked as it was", () => {
        expect(parseInput(body())?.context).toStrictEqual(areaContext());
    });

    it.each(["at", "ch", "de"])("takes the area %s", (area) => {
        expect(parseInput(body({ area }))?.context.area).toBe(area);
    });

    it.each(["AT", "fr", "", null, 1, {}])("refuses %j rather than reading it as Germany", (area) => {
        expect(parseInput(body({ area }))).toBeUndefined();
    });
});

describe("the countries whose own rules are on, in a check request", () => {
    it("is empty in the input when the request has none, so a request from an older service is checked as it was", () => {
        expect(parseInput(body({ area: "at" }))?.context.areaRules).toStrictEqual([]);
        expect(parseInput(body({ area: "at", areaRules: [] }))?.context.areaRules).toStrictEqual([]);
    });

    it.each([
        [["at"], ["at"]],
        [["ch"], ["ch"]],
        [
            ["ch", "at"],
            ["at", "ch"],
        ],
    ])("takes %j as %j", (areaRules, expected) => {
        expect(parseInput(body({ area: "ch", areaRules }))?.context.areaRules).toEqual(expected);
    });

    it.each([["at"], [["de"]], [["AT"]], [["at", "at"]], [["at", "ch", "de"]], [[1]], [null], [{}]])(
        "refuses %j rather than reading it as none",
        (areaRules) => {
            expect(parseInput(body({ area: "at", areaRules }))).toBeUndefined();
        },
    );
});
