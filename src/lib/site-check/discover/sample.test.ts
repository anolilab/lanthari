/* eslint-disable unicorn/no-array-reverse -- the lib target has no toReversed; the array is a copy */
import { describe, expect, it } from "vitest";

import { sampleOf } from "@/lib/site-check/discover/sample";
import type { InventoryEntry } from "@/lib/site-check/http-types";
import { urlKey } from "@/lib/site-check/scan/scan";

const entry = (path: string, section: string, lastmod?: string): InventoryEntry => {
    return { lastmod, section, url: `https://example.test${path}` };
};

const KEY = (path: string) => urlKey(`https://example.test${path}`);

const SITE: InventoryEntry[] = [
    entry("/blog/a", "/blog", "2026-01-01"),
    entry("/blog/b", "/blog", "2026-03-01"),
    entry("/blog/c", "/blog", "2026-02-01"),
    entry("/shop/x", "/shop", "2026-05-01"),
    entry("/shop/y", "/shop"),
    entry("/docs/1", "/docs", "2026-04-01"),
    entry("/", "/"),
];

const paths = (urls: string[]): string[] => urls.map((url) => url.replace("https://example.test", ""));

describe("sampleOf", () => {
    it("takes one page of each section that nothing was read from, the most recently changed first", () => {
        const sample = sampleOf({ budget: 3, covered: new Set(["/"]), entries: SITE, taken: new Set([KEY("/")]) });

        expect(paths(sample)).toStrictEqual(["/shop/x", "/docs/1", "/blog/b"]);
    });

    it("skips sections a page was read from and pages already taken", () => {
        const sample = sampleOf({ budget: 10, covered: new Set(["/shop"]), entries: SITE, onlySections: true, taken: new Set([KEY("/shop/x")]) });

        expect(paths(sample)).not.toContain("/shop/y");
        expect(paths(sample)).toContain("/docs/1");
    });

    it("orders the sections largest first for a step that wants the big parts of a site", () => {
        const sample = sampleOf({ budget: 2, covered: new Set(), entries: SITE, onlySections: true, taken: new Set() });

        expect(paths(sample)).toStrictEqual(["/blog/b", "/shop/x"]);
    });

    it("follows the section pages with the rotation, in its order", () => {
        const sample = sampleOf({
            budget: 6,
            covered: new Set(),
            entries: SITE,
            rotation: ["https://example.test/blog/a", "https://example.test/gone", "https://example.test/shop/y"],
            taken: new Set(),
        });

        // At most half of the budget goes to sections (the 4 sections are cut to 3), each with the page the rotation names first, then the rotation, then the rest in turn.
        expect(paths(sample)).toStrictEqual(["/docs/1", "/blog/a", "/", "/shop/y", "/blog/b", "/shop/x"]);
    });

    it("moves the section page through a section with the rotation instead of taking the same page every check", () => {
        const first = sampleOf({
            budget: 2,
            covered: new Set(),
            entries: SITE,
            rotation: ["https://example.test/blog/c", "https://example.test/shop/y"],
            taken: new Set(),
            onlySections: true,
        });
        const second = sampleOf({
            budget: 2,
            covered: new Set(),
            entries: SITE,
            rotation: ["https://example.test/blog/a", "https://example.test/shop/x"],
            taken: new Set(),
            onlySections: true,
        });

        expect(paths(first)).toContain("/blog/c");
        expect(paths(second)).toContain("/blog/a");
    });

    it("fills the rest of the budget one page of each section in turn when there is no rotation", () => {
        const sample = sampleOf({ budget: 7, covered: new Set(), entries: SITE, taken: new Set() });

        expect(paths(sample)).toStrictEqual(["/shop/x", "/docs/1", "/blog/b", "/", "/blog/c", "/shop/y", "/blog/a"]);
    });

    it("never goes over the budget, and gives nothing for no budget", () => {
        expect(sampleOf({ budget: 3, covered: new Set(), entries: SITE, taken: new Set() })).toHaveLength(3);
        expect(sampleOf({ budget: 0, covered: new Set(), entries: SITE, taken: new Set() })).toStrictEqual([]);
    });

    it("gives the same sample for the same input, whatever order the list came in", () => {
        const input = { budget: 5, covered: new Set<string>(), taken: new Set<string | undefined>() };
        const first = sampleOf({ ...input, entries: SITE });
        const second = sampleOf({ ...input, entries: [...SITE].reverse() });

        expect(second).toStrictEqual(first);
    });

    it("counts an address once when the list holds it with and without www", () => {
        const sample = sampleOf({
            budget: 5,
            covered: new Set(),
            entries: [entry("/a", "/x"), { section: "/x", url: "https://www.example.test/a" }],
            taken: new Set(),
        });

        expect(sample).toHaveLength(1);
    });

    it("treats an empty rotation as none: the section pages take the whole budget, not half of it", () => {
        const sections = sampleOf({ budget: 3, covered: new Set(), entries: SITE, rotation: [], taken: new Set() });

        expect(sections).toHaveLength(3);
        expect(new Set(paths(sections).map((path) => path.split("/", 2)[1]))).toStrictEqual(new Set(["blog", "docs", "shop"]));
        expect(paths(sampleOf({ budget: 4, covered: new Set(), entries: SITE, rotation: [], taken: new Set() }))).toStrictEqual(
            paths(sampleOf({ budget: 4, covered: new Set(), entries: SITE, taken: new Set() })),
        );
    });

    it("reads a lastmod without a zone as UTC, whatever the time zone of the machine", () => {
        const dated = [entry("/zoned", "/a", "2026-01-02T00:30:00+01:00"), entry("/plain", "/b", "2026-01-01T23:00:00")];
        const original = process.env.TZ;
        const order: string[][] = [];

        try {
            for (const zone of ["UTC", "Pacific/Pago_Pago", "Pacific/Kiritimati"]) {
                process.env.TZ = zone;
                order.push(paths(sampleOf({ budget: 2, covered: new Set(), entries: dated, onlySections: true, taken: new Set() })));
            }
        } finally {
            if (original === undefined) {
                delete process.env.TZ;
            } else {
                process.env.TZ = original;
            }
        }

        // 23:30 UTC (the zoned one) is later than 23:00 UTC (the plain one) in every zone.
        expect(order).toStrictEqual([
            ["/zoned", "/plain"],
            ["/zoned", "/plain"],
            ["/zoned", "/plain"],
        ]);
    });
});
