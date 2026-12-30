import { describe, expect, it } from "vitest";

import { figureRange, sumMetrics } from "../../src/lib/admin-figures";

const NOW = Date.UTC(2026, 11, 27, 23, 59);
const day = (ago: number): string => new Date(NOW - ago * 86_400_000).toISOString().slice(0, 10);

describe("the sums of the daily counters", () => {
    it("put each day in the right window, with today as the first day", () => {
        const rows = [0, 6, 7, 29, 30, 59].map((ago, index) => ({ count: 10 ** index, day: day(ago), metric: "check_finished" as const }));

        expect(sumMetrics(rows, NOW).find((row) => row.metric === "check_finished")).toEqual({ last30: 1111, last7: 11, metric: "check_finished", previous30: 110_000 });
    });

    it("show a counter that never counted as zero", () => {
        expect(sumMetrics([], NOW).find((row) => row.metric === "assistant_approved")).toEqual({ last30: 0, last7: 0, metric: "assistant_approved", previous30: 0 });
    });

    it("read exactly the 60 days they need", () => {
        expect(figureRange(NOW)).toEqual({ from: day(59), to: day(0) });
    });
});
