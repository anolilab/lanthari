import { describe, expect, it } from "vitest";

import { collectShots } from "@/lib/site-check/a11y/collect-shots";
import { MAX_SHOT_BYTES, MAX_SHOTS_PER_SCAN } from "@/lib/site-check/a11y/types";
import type { A11yPage, A11yShot } from "@/lib/site-check/a11y/types";
import { pass, scan, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";

const shot = (overrides: Partial<A11yShot> = {}): A11yShot => {
    return { base64: "AAAA", height: 40, mime: "image/jpeg", width: 40, ...overrides };
};

const pictured = (selector: string, ...given: [] | [A11yShot | undefined]) => {
    return { id: "image-alt", impact: "serious" as const, nodeCount: 1, nodes: [{ selector, shot: given.length === 0 ? shot() : given[0], snippet: "<img>" }] };
};

const page = (path: string, selectors: string[], overrides: Partial<A11yPage> = {}): A11yPage =>
    scanned(path, "start", { baseline: pass({ violations: selectors.map((selector) => pictured(selector)) }), ...overrides });

describe(collectShots, () => {
    it("lists the picture of each element with its page and selector, in page order", () => {
        const refs = collectShots(scan([page("/", ["img.a"]), page("/b", ["img.b"])]));

        expect(refs.map((ref) => [ref.page, ref.selector])).toStrictEqual([
            ["https://example.test/", "img.a"],
            ["https://example.test/b", "img.b"],
        ]);
        expect(refs[0]).toMatchObject({ base64: "AAAA", height: 40, mime: "image/jpeg", width: 40 });
    });

    it("lists an element once, however many passes and rules name it", () => {
        const twice = scanned("/", "start", { baseline: pass({ violations: [pictured("img.a")] }), wcag22: pass({ violations: [pictured("img.a")] }) });

        expect(collectShots(scan([twice]))).toHaveLength(1);
    });

    it("leaves out a page that was not scanned, a node without a picture, and a picture that is not a small JPEG", () => {
        const heavy = shot({ base64: "A".repeat(Math.ceil(((MAX_SHOT_BYTES + 100) * 4) / 3)) });
        const png = { ...shot(), mime: "image/png" } as unknown as A11yShot;
        const refs = collectShots(
            scan([
                skipped("/gone"),
                scanned("/", "start", {
                    baseline: pass({ violations: [pictured("img.none", undefined), pictured("img.big", heavy), pictured("img.png", png), pictured("img.ok")] }),
                }),
            ]),
        );

        expect(refs.map((ref) => ref.selector)).toStrictEqual(["img.ok"]);
    });

    it("never lists more than 30", () => {
        const selectors = Array.from({ length: MAX_SHOTS_PER_SCAN + 20 }, (_value, index) => `img.n${String(index)}`);

        expect(collectShots(scan([page("/", selectors)]))).toHaveLength(MAX_SHOTS_PER_SCAN);
    });
});
