import { describe, expect, it } from "vitest";

import type { FetchedFile, Tally } from "@/lib/site-check/performance/metrics";
import { metricsFrom } from "@/lib/site-check/performance/metrics";

/** What the observers of a page recorded, as `readoutProgram` hands it over. Nothing here opens a browser. */
const recorded = (): { [key: string]: unknown } => {
    return {
        images: [
            { naturalWidth: 1600, url: "https://example.test/img/hero%20big.jpg?v=3", width: 200 },
            { naturalWidth: 400, url: "https://example.test/img/logo.png", width: 200 },
            { naturalWidth: 800, url: "https://example.test/img/small.png", width: 0 },
        ],
        lcp: [
            { size: 100, tag: "H1", time: 900, url: "" },
            { size: 90_000, tag: "IMG", time: 2400.6, url: "https://example.test/img/hero%20big.jpg?v=3" },
        ],
        longTasks: [
            { duration: 80, start: 100 },
            { duration: 120, start: 1200 },
            { duration: 40, start: 1500 },
            { duration: 300, start: 5000 },
        ],
        navigation: { responseStart: 640.4 },
        now: 7000,
        paints: [
            { name: "first-paint", time: 800 },
            { name: "first-contentful-paint", time: 900.2 },
        ],
        pixelRatio: 1.75,
        shifts: [
            { hadRecentInput: false, time: 1000, value: 0.05 },
            { hadRecentInput: false, time: 1400, value: 0.04 },
            { hadRecentInput: true, time: 1500, value: 0.5 },
            { hadRecentInput: false, time: 4000, value: 0.08 },
        ],
    };
};

const FILES: FetchedFile[] = [
    { bytes: 30_000, kind: "document", url: "https://example.test/" },
    { bytes: 250_000, kind: "image", url: "https://example.test/img/hero%20big.jpg?v=3" },
    { bytes: 120_000, kind: "image", url: "https://example.test/img/logo.png" },
    { bytes: 5000, kind: "image", url: "https://example.test/img/small.png" },
    { bytes: 90_000, kind: "image", url: "https://example.test/img/extra.png" },
    { bytes: 300_000, kind: "script", url: "https://example.test/app.js" },
    { bytes: 20_000, kind: "style", url: "https://example.test/app.css" },
    { bytes: 40_000, kind: "font", url: "https://example.test/f.woff2" },
];

const tally = (overrides: Partial<Tally> = {}): Tally => {
    return { failedImages: new Map(), files: FILES, requests: 12, ...overrides };
};

describe("the numbers of a page", () => {
    it("reads each number from the recorded entries", () => {
        const metrics = metricsFrom(recorded(), tally());

        expect(metrics).toMatchObject({
            bytes: { document: 30_000, font: 40_000, image: 465_000, other: 0, script: 300_000, style: 20_000 },
            fcp: 900,
            lcp: 2401,
            lcpElement: "img (hero big.jpg)",
            requests: 12,
            totalBytes: 855_000,
            ttfb: 640,
        });
    });

    it("takes the largest session window of layout shifts and leaves out shifts after input", () => {
        // 0.05 and 0.04 are one window (0.09, the shift after input is left out); the one at 4000 ms starts another (0.08).
        expect(metricsFrom(recorded(), tally())?.cls).toBeCloseTo(0.09, 6);

        const chained = {
            ...recorded(),
            shifts: [0, 900, 1800, 2700, 3600, 4500, 5400].map((time) => {
                return { hadRecentInput: false, time, value: 0.02 };
            }),
        };

        // Each shift is under a second after the last, but a window ends after five seconds: 0, 900, ... 4500 are one (0.12), 5400 starts the next.
        expect(metricsFrom(chained, tally())?.cls).toBeCloseTo(0.12, 6);
    });

    it("counts the blocking time of long tasks between first contentful paint and the moment the page was read", () => {
        // The task at 100 ms is before the first paint. 70 from 1200, 0 from 1500 and 250 from 5000.
        expect(metricsFrom(recorded(), tally())?.tbt).toBe(70 + 250);
        // A page that was read at 4000 ms has not run the last task yet.
        expect(metricsFrom({ ...recorded(), now: 4000 }, tally())?.tbt).toBe(70);
    });

    it("counts a long task that runs across the first paint only from the paint on", () => {
        // 860 to 1060 ms: 160 ms after the paint at 900, 110 of it beyond the first 50.
        expect(metricsFrom({ ...recorded(), longTasks: [{ duration: 200, start: 860 }] }, tally())?.tbt).toBe(110);
    });

    it("stops counting five seconds after the load event, so a page that keeps working is not charged for it", () => {
        // Loaded at 1000 ms: the window ends at 6000, so the task at 5000 counts only up to it (1000 ms, 950 beyond 50).
        const late = { ...recorded(), longTasks: [{ duration: 2000, start: 5000 }], navigation: { loadEventEnd: 1000, responseStart: 640 }, now: 30_000 };

        expect(metricsFrom(late, tally())?.tbt).toBe(950);
    });

    it("lists the three largest images and marks one that is over 100 KB and delivered more than 1.5 times wider than shown", () => {
        const { images } = metricsFrom(recorded(), tally()) ?? { images: [] };

        // 1600 px delivered for 200 css px at a pixel ratio of 1.75 is 350 device px: over 1.5 times. 400 px for 350 is not; and 120 KB of it is large enough to count.
        expect(images.map((image) => [image.name, image.bytes, image.isOversized])).toStrictEqual([
            ["hero big.jpg", 250_000, true],
            ["logo.png", 120_000, false],
            ["extra.png", 90_000, false],
        ]);
        expect(images[0]).toMatchObject({ naturalWidth: 1600, shownWidth: 350 });
    });

    it("does not call an image oversized when it is under 100 KB, or when it is not shown", () => {
        const small = metricsFrom(
            recorded(),
            tally({
                files: [
                    { bytes: 99_000, kind: "image", url: "https://example.test/img/hero%20big.jpg?v=3" },
                    { bytes: 900_000, kind: "image", url: "https://example.test/img/small.png" },
                ],
            }),
        );

        expect(small?.images.map((image) => image.isOversized)).toStrictEqual([false, false]);
    });

    it("counts a file the page asked for twice once", () => {
        const twice = metricsFrom(recorded(), tally({ files: [...FILES, { bytes: 310_000, kind: "script", url: "https://example.test/app.js" }] }));

        expect(twice?.bytes.script).toBe(310_000);
    });

    it("gives no first contentful paint, largest paint or first byte for a page that reported none, and zero for the rest", () => {
        const metrics = metricsFrom({ now: 5000 }, tally({ files: [] }));

        expect(metrics).toMatchObject({ cls: 0, fcp: undefined, images: [], lcp: undefined, lcpElement: "", totalBytes: 0, ttfb: undefined });
        // Without a first paint there is no point to count blocking from.
        expect(metrics?.tbt).toBeUndefined();
    });

    it("is not fooled by a page that sends anything else: wrong types, negative numbers, huge lists, no answer", () => {
        expect(metricsFrom(undefined, tally())).toBeUndefined();
        expect(metricsFrom("text", tally())).toBeUndefined();
        expect(metricsFrom({ now: "late" }, tally())).toBeUndefined();

        const hostile = {
            images: Array.from({ length: 10_000 }, () => {
                return { naturalWidth: -5, url: 7, width: NaN };
            }),
            lcp: [{ time: -1 }, { time: "soon" }, null, 5],
            longTasks: [{ duration: Infinity, start: 10 }],
            navigation: "none",
            now: 100,
            paints: [{ name: "first-contentful-paint", time: -3 }],
            shifts: [{ hadRecentInput: false, time: 1, value: NaN }],
        };

        expect(metricsFrom(hostile, tally())).toMatchObject({ cls: 0, fcp: undefined, lcp: undefined, ttfb: undefined });
        expect(metricsFrom(hostile, tally())?.tbt).toBeUndefined();
    });

    it("keeps a name short and free of backticks", () => {
        const long = `https://example.test/${"a".repeat(300)}\`.jpg`;
        const metrics = metricsFrom(recorded(), tally({ files: [{ bytes: 200_000, kind: "image", url: long }] }));

        expect(metrics?.images[0]?.name.length).toBeLessThanOrEqual(80);
        expect(metrics?.images[0]?.name).not.toContain("`");
    });
});

describe("broken images", () => {
    const image = (url: string, isBroken: boolean) => {
        return { isBroken, naturalWidth: isBroken ? 0 : 100, url, width: 100 };
    };
    const brokenOf = (images: unknown[], failed: [string, number][]) =>
        metricsFrom({ ...recorded(), images }, tally({ failedImages: new Map(failed) }))?.brokenImages;

    it("counts an image only when the page shows no picture and its address answered with an error", () => {
        const a = "https://example.test/img/b%20c.png?v=1";

        expect(brokenOf([image(a, true)], [[a, 404]])).toStrictEqual({ count: 1, name: "b c.png", status: 404 });
        // An error answer that still held a picture, or an image a script replaced.
        expect(brokenOf([image(a, false)], [[a, 404]])).toStrictEqual({ count: 0, name: "", status: 0 });
        // Refused by the guard, turned away, or not loaded in time: no error answer was kept.
        expect(brokenOf([image(a, true)], [])).toStrictEqual({ count: 0, name: "", status: 0 });
    });

    it("counts an address once and names the same file in any order", () => {
        const [a, b] = ["https://example.test/a.png", "https://example.test/b.png"];
        const failed: [string, number][] = [
            [b, 500],
            [a, 410],
        ];

        expect(brokenOf([image(b, true), image(a, true), image(`${a}#icon`, true)], failed)).toStrictEqual({ count: 2, name: "a.png", status: 410 });
        expect(brokenOf([image(a, true), image(b, true)], failed)).toStrictEqual({ count: 2, name: "a.png", status: 410 });
    });

    it("finds an address that the page's answer cut", () => {
        const long = `https://example.test/x.png?${"q".repeat(500)}`;

        expect(brokenOf([image(long.slice(0, 300), true)], [[long, 404]])).toMatchObject({ count: 1, name: "x.png" });
    });
});
