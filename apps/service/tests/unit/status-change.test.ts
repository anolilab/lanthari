import { describe, expect, it } from "vitest";

import { keysApart, statusCalls } from "../../src/lib/status-change";
import { MAX_STATUS_BATCH } from "../../lunora/lib/finding-status";

/** Taking back a status that was set for several findings at once: each gets the one it had. */
describe("statusCalls", () => {
    it("makes one call for each earlier status, with the findings that had it", () => {
        expect(
            statusCalls([
                { anchor: "a", siteId: "s1", status: "open" },
                { anchor: "a", siteId: "s2", status: "ignored" },
                { anchor: "b", siteId: "s1", status: "open" },
            ]),
        ).toEqual([
            { items: [{ anchor: "a", siteId: "s1" }, { anchor: "b", siteId: "s1" }], status: "open" },
            { items: [{ anchor: "a", siteId: "s2" }], status: "ignored" },
        ]);
    });

    it("splits what one call cannot take, and calls nothing for no finding", () => {
        const many = Array.from({ length: MAX_STATUS_BATCH + 1 }, (_, index) => ({ anchor: String(index), siteId: "s", status: "open" as const }));

        expect(statusCalls(many).map((call) => call.items.length)).toEqual([MAX_STATUS_BATCH, 1]);
        expect(statusCalls([])).toEqual([]);
    });
});

describe("keysApart", () => {
    it("numbers the repeats and leaves the first of each as it is", () => {
        expect(keysApart(["a", "b", "a", "a"])).toEqual(["a", "b", "a#2", "a#3"]);
    });
});
