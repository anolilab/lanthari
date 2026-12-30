import { describe, expect, it } from "vitest";

import { monthLabel, monthWindow, nextReportAt, reportMonthOf } from "../../lunora/lib/report-schedule";

/** The monthly report's calendar: 07:00 on the 1st in Berlin, on both sides of the change to and from summer time. */

const iso = (at: number): string => new Date(at).toISOString();

describe("the time of sending", () => {
    it("is 07:00 Berlin on the 1st: 06:00 UTC in winter, 05:00 UTC in summer", () => {
        expect(iso(nextReportAt(Date.UTC(2026, 11, 5, 10)))).toBe("2027-01-01T06:00:00.000Z");
        expect(iso(nextReportAt(Date.UTC(2026, 10, 30, 10)))).toBe("2026-12-01T06:00:00.000Z");
        expect(iso(nextReportAt(Date.UTC(2026, 3, 15, 10)))).toBe("2026-05-01T05:00:00.000Z");
    });

    it("is right on the 1st of April, after the change to summer time, and on the 1st of November, after the change back", () => {
        expect(iso(nextReportAt(Date.UTC(2026, 2, 20)))).toBe("2026-04-01T05:00:00.000Z");
        expect(iso(nextReportAt(Date.UTC(2026, 9, 20)))).toBe("2026-11-01T06:00:00.000Z");
        expect(iso(nextReportAt(Date.UTC(2027, 2, 31, 23)))).toBe("2027-04-01T05:00:00.000Z");
        expect(iso(nextReportAt(Date.UTC(2027, 9, 31, 23)))).toBe("2027-11-01T06:00:00.000Z");
    });

    it("is strictly after now: at the moment itself the next month follows", () => {
        const at = Date.UTC(2026, 11, 1, 6);

        expect(nextReportAt(at - 1)).toBe(at);
        expect(iso(nextReportAt(at))).toBe("2027-01-01T06:00:00.000Z");
        expect(iso(nextReportAt(Date.UTC(2026, 11, 1, 5, 59)))).toBe("2026-12-01T06:00:00.000Z");
    });

    it("rolls over the end of the year", () => {
        expect(iso(nextReportAt(Date.UTC(2026, 11, 31, 23, 30)))).toBe("2027-01-01T06:00:00.000Z");
    });
});

describe("the month a report covers", () => {
    it("is the month before the one the sending falls in, in Berlin", () => {
        expect(reportMonthOf(Date.UTC(2026, 11, 1, 6))).toBe("2026-11");
        expect(reportMonthOf(Date.UTC(2027, 0, 1, 6))).toBe("2026-12");
        expect(reportMonthOf(Date.UTC(2026, 3, 1, 5))).toBe("2026-03");
    });

    it("comes from the instant of sending, so a late or retried job covers the same month", () => {
        const planned = Date.UTC(2026, 11, 1, 6);

        expect(reportMonthOf(planned)).toBe(reportMonthOf(planned + 3 * 24 * 3_600_000));
        // Berlin is already in December when UTC is still on 30 November, 23:30.
        expect(reportMonthOf(Date.UTC(2026, 10, 30, 23, 30))).toBe("2026-11");
    });

    it("has a window from Berlin midnight to Berlin midnight, across a clock change", () => {
        expect(monthWindow("2026-11")).toEqual({ end: Date.UTC(2026, 10, 30, 23), start: Date.UTC(2026, 9, 31, 23) });
        expect(monthWindow("2026-03")).toEqual({ end: Date.UTC(2026, 2, 31, 22), start: Date.UTC(2026, 1, 28, 23) });
        expect(monthWindow("2026-12").end).toBe(Date.UTC(2026, 11, 31, 23));
    });

    it("is named in the reader's language", () => {
        expect(monthLabel("de", "2026-11")).toBe("November 2026");
        expect(monthLabel("de", "2026-03")).toBe("März 2026");
        expect(monthLabel("en", "2026-03")).toBe("March 2026");
    });
});
