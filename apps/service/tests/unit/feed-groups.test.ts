import { describe, expect, it } from "vitest";

import type { FeedEntry } from "../../lunora/activity";
import { dayOf, feedDays, mergeEntries } from "../../src/lib/feed-groups";

/** The activity panel's list: neighbours that say the same thing become one entry, and the list is cut by day. */

const NOW = new Date(2026, 11, 12, 15, 0).getTime();
const HOUR = 3_600_000;
const entry = (id: string, action: string, createdAt: number, extra: Partial<FeedEntry> = {}): FeedEntry => ({
    _id: id,
    action,
    actorId: "u1",
    createdAt,
    meta: {},
    subjectType: "site",
    ...extra,
});

describe("mergeEntries", () => {
    it("merges neighbours of the same action and person", () => {
        const groups = mergeEntries([
            entry("a", "finding.ignored", 3, { subjectId: "s1" }),
            entry("b", "finding.ignored", 2, { subjectId: "s2" }),
            entry("c", "finding.fixed", 1),
        ]);

        expect(groups.map((group) => group.map((item) => item._id))).toStrictEqual([["a", "b"], ["c"]]);
    });

    it("does not merge across another entry in between", () => {
        const groups = mergeEntries([entry("a", "finding.ignored", 3), entry("b", "finding.fixed", 2), entry("c", "finding.ignored", 1)]);

        expect(groups).toHaveLength(3);
    });

    it("does not merge two people", () => {
        expect(mergeEntries([entry("a", "finding.ignored", 2), entry("b", "finding.ignored", 1, { actorId: "u2" })])).toHaveLength(2);
    });

    it("ignores the finding and the run an entry names, but not the rest of its meta", () => {
        expect(
            mergeEntries([entry("a", "finding.ignored", 2, { meta: { anchor: "x" } }), entry("b", "finding.ignored", 1, { meta: { anchor: "y" } })]),
        ).toHaveLength(1);
        expect(
            mergeEntries([
                entry("a", "run.finished", 2, { meta: { newCount: 3, runId: "r1" } }),
                entry("b", "run.finished", 1, { meta: { newCount: 4, runId: "r2" } }),
            ]),
        ).toHaveLength(2);
    });

    it("is empty for no entries", () => {
        expect(mergeEntries([])).toStrictEqual([]);
    });
});

describe("dayOf", () => {
    it("names today and yesterday and gives other days as their start", () => {
        expect(dayOf(NOW - HOUR, NOW)).toBe("today");
        expect(dayOf(new Date(2026, 11, 11, 23, 0).getTime(), NOW)).toBe("yesterday");
        expect(dayOf(new Date(2026, 11, 5, 12, 0).getTime(), NOW)).toBe(new Date(2026, 11, 5).getTime());
    });
});

describe("feedDays", () => {
    it("cuts the list by day in order, and merges only within a day", () => {
        const days = feedDays(
            [
                entry("a", "finding.ignored", NOW - HOUR),
                entry("b", "finding.ignored", NOW - 2 * HOUR),
                entry("c", "finding.ignored", new Date(2026, 11, 11, 20, 0).getTime()),
            ],
            NOW,
        );

        expect(days.map((day) => [day.day, day.groups.map((group) => group.length)])).toStrictEqual([
            ["today", [2]],
            ["yesterday", [1]],
        ]);
    });
});
