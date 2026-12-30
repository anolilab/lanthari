import { describe, expect, it } from "vitest";

import { pinnedTargets } from "@/lib/site-check/performance/measure-site.server";
import { urlKey } from "@/lib/site-check/scan/scan";

const ORIGIN = "https://example.test";

describe("the pinned pages to measure", () => {
    it("resolves paths on the origin the start page landed on, in order, each once", () => {
        expect(pinnedTargets(ORIGIN, ["/a", "/b?x=1", "/a", "/b?x=1"], new Set()).map((target) => target.url)).toStrictEqual([
            `${ORIGIN}/a`,
            `${ORIGIN}/b?x=1`,
        ]);
    });

    it("drops what leaves the site, what is not a path, and the start page itself", () => {
        const urls = pinnedTargets(ORIGIN, ["//evil.test/x", "https://evil.test/", "a/b", "", "/", "/ok"], new Set([urlKey(`${ORIGIN}/`)])).map(
            (target) => target.url,
        );

        expect(urls).toStrictEqual([`${ORIGIN}/ok`]);
    });

    it("marks every target as pinned", () => {
        expect(pinnedTargets(ORIGIN, ["/a"], new Set()).map((target) => target.role)).toStrictEqual(["pinned"]);
    });
});
