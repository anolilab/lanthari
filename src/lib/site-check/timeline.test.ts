import { describe, expect, it } from "vitest";

import { counted, createTimeline, measured, noted, withTimeline } from "@/lib/site-check/timeline";

/** A clock the test moves by hand, and a memory reading it sets. */
const clockAt = (start: number) => {
    let time = start;
    let rss = 100;

    return {
        advance: (ms: number): void => {
            time += ms;
        },
        now: (): number => time,
        rss: (): number => rss,
        setRss: (bytes: number): void => {
            rss = bytes;
        },
    };
};

describe("createTimeline", () => {
    it("records a span against the injected clock, from the start of the timeline", async () => {
        const clock = clockAt(5000);
        const timeline = createTimeline({ now: clock.now, rss: clock.rss });

        clock.advance(300);
        await timeline.measure("http-scan", async () => {
            clock.advance(1200);
        });

        expect(timeline.read().spans).toStrictEqual([{ endMs: 1500, phase: "http-scan", startMs: 300 }]);
        expect(timeline.read().totalMs).toBe(1500);
    });

    it("records a span for work that throws, and passes the failure on", async () => {
        const clock = clockAt(0);
        const timeline = createTimeline({ now: clock.now, rss: clock.rss });

        await expect(
            timeline.measure("shop", async () => {
                clock.advance(40);

                throw new Error("boom");
            }),
        ).rejects.toThrow("boom");
        expect(timeline.read().spans).toStrictEqual([{ endMs: 40, phase: "shop", startMs: 0 }]);
    });

    it("keeps the memory at the start and the most seen at the end of a phase", async () => {
        const clock = clockAt(0);
        const timeline = createTimeline({ now: clock.now, rss: clock.rss });

        await timeline.measure("a", async () => {
            clock.setRss(900);
        });
        await timeline.measure("b", async () => {
            clock.setRss(300);
        });

        expect(timeline.read().memory).toStrictEqual({ maxRssBytes: 900, startRssBytes: 100 });
    });

    it("counts and notes by name, and a note merges into the one before", () => {
        const timeline = createTimeline({ now: () => 0, rss: () => 0 });

        timeline.count("doh-asked");
        timeline.count("doh-asked", 2);
        timeline.note("consent:none", { budgetMs: 27_000 });
        timeline.note("consent:none", { outcome: "captured" });

        expect(timeline.read().counts).toStrictEqual({ "doh-asked": 3 });
        expect(timeline.read().notes).toStrictEqual({ "consent:none": { budgetMs: 27_000, outcome: "captured" } });
    });
});

describe("the active timeline", () => {
    it("is the one a check runs in, also across awaits and in branches that run side by side", async () => {
        const clock = clockAt(0);
        const first = createTimeline({ now: clock.now, rss: clock.rss });
        const second = createTimeline({ now: clock.now, rss: clock.rss });

        await Promise.all([
            withTimeline(first, async () => {
                await Promise.resolve();
                await measured("consent", async () => {
                    clock.advance(10);
                });
                counted("wait-cut:none");
            }),
            withTimeline(second, async () => {
                await measured("accessibility", async () => {
                    clock.advance(5);
                });
                noted("budgets", { scanMs: 1 });
            }),
        ]);

        expect(first.read().spans.map((span) => span.phase)).toStrictEqual(["consent"]);
        expect(first.read().counts).toStrictEqual({ "wait-cut:none": 1 });
        expect(second.read().spans.map((span) => span.phase)).toStrictEqual(["accessibility"]);
        expect(second.read().notes).toStrictEqual({ budgets: { scanMs: 1 } });
    });

    it("runs the work and records nothing when no timeline is active", async () => {
        await expect(measured("dns", async () => "answer")).resolves.toBe("answer");

        counted("x");
        noted("y", { z: 1 });
    });
});
