import { describe, expect, it } from "vitest";

import { buildSitemap } from "~/lib/sitemap";

describe("buildSitemap", () => {
    it("lists every path on the base address, with the day it changed when it is known", () => {
        const xml = buildSitemap("https://example.test", [{ path: "/" }, { lastmod: "2026-12-12", path: "/blog/a" }]);

        expect(xml).toContain("<loc>https://example.test/</loc></url>");
        expect(xml).toContain("<loc>https://example.test/blog/a</loc><lastmod>2026-12-12</lastmod></url>");
        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    });

    it("escapes characters that XML reserves", () => {
        expect(buildSitemap("https://example.test", [{ path: "/a?x=1&y=<2>" }])).toContain("<loc>https://example.test/a?x=1&amp;y=&lt;2&gt;</loc>");
    });
});
