import { describe, expect, it } from "vitest";

import { page } from "@/lib/site-check/rules/seo/fixtures";
import { isRobotsTxt, navigationLinks, parseSitemap, parseSitemapEntries, robotsSitemaps } from "@/lib/site-check/scan/sitemap";

describe("robotsSitemaps", () => {
    it("lists the sitemap lines once, in order, whatever the case", () => {
        const robots =
            "User-agent: *\nDisallow: /admin\nSitemap: https://example.test/a.xml\r\nsitemap:https://example.test/b.xml\nSitemap: https://example.test/a.xml\n";

        expect(robotsSitemaps(robots)).toStrictEqual(["https://example.test/a.xml", "https://example.test/b.xml"]);
        expect(robotsSitemaps("User-agent: *\nDisallow:\n")).toStrictEqual([]);
    });

    it("leaves a comment off the address, and reads no sitemap from a commented-out line", () => {
        const robots = "User-agent: *\n# Sitemap: https://example.test/old.xml\nSitemap: https://example.test/a.xml # the main one\n";

        expect(robotsSitemaps(robots)).toStrictEqual(["https://example.test/a.xml"]);
    });
});

describe("isRobotsTxt", () => {
    it("accepts a robots.txt and rejects an HTML page or an error", () => {
        expect(isRobotsTxt(page("User-agent: *\nDisallow:\n"))).toBe(true);
        expect(isRobotsTxt(page("<!doctype html><title>Nicht gefunden</title>"))).toBe(false);
        expect(isRobotsTxt(page("User-agent: *", { status: 404 }))).toBe(false);
    });
});

describe("parseSitemap", () => {
    it("reads an index and a URL set", () => {
        expect(parseSitemap("<sitemapindex><sitemap><loc>https://example.test/p.xml</loc></sitemap></sitemapindex>")).toStrictEqual({
            kind: "index",
            locs: ["https://example.test/p.xml"],
        });
        expect(parseSitemap("<urlset><url><loc> https://example.test/a?x=1&amp;y=2 </loc></url><url><loc></loc></url></urlset>")).toStrictEqual({
            kind: "urlset",
            locs: ["https://example.test/a?x=1&y=2"],
        });
    });

    it("finds nothing in a file that is not a sitemap", () => {
        expect(parseSitemap("<html><loc>https://example.test/</loc></html>").locs).toStrictEqual([]);
    });
});

describe("navigationLinks", () => {
    const start = (body: string) => page(body, { finalUrl: "https://www.example.test/", role: "start" });

    it("takes same-site page links from the nav and leaves out the rest", () => {
        const links = navigationLinks(
            start(
                '<nav><a href="/a/">A</a><a href="https://example.test/a">again</a><a href="#top">top</a><a href="mailto:x@example.test">mail</a><a href="/file.pdf">pdf</a><a href="https://other.test/x">out</a><a href="/">home</a><a href="/b#frag">B</a></nav><a href="/outside">not in nav</a>',
            ),
            8,
        );

        expect(links).toStrictEqual(["https://www.example.test/a/", "https://www.example.test/b"]);
    });

    it("falls back to the header and keeps to the limit", () => {
        const body = `<header>${["a", "b", "c", "d"].map((name) => `<a href="/${name}">${name}</a>`).join("")}</header>`;

        expect(navigationLinks(start(body), 3)).toHaveLength(3);
        expect(navigationLinks(start("<p>kein Menü</p>"), 8)).toStrictEqual([]);
    });
});

describe("parseSitemapEntries", () => {
    it("reads each entry's address and lastmod, and leaves out a lastmod that is not a date", () => {
        const { entries, kind } = parseSitemapEntries(
            [
                "<urlset>",
                "<url><loc>https://example.test/a</loc><lastmod>2026-02-03T10:00:00+01:00</lastmod></url>",
                "<URL><LOC>https://example.test/b</LOC><lastmod>soon</lastmod></URL>",
                "</urlset>",
            ].join(""),
        );

        expect(kind).toBe("urlset");
        expect(entries).toStrictEqual([
            { lastmod: "2026-02-03T10:00:00+01:00", loc: "https://example.test/a" },
            { lastmod: undefined, loc: "https://example.test/b" },
        ]);
    });

    it("reads the files of an index", () => {
        const { entries, kind } = parseSitemapEntries("<sitemapindex><sitemap><loc>https://example.test/a.xml</loc></sitemap></sitemapindex>");

        expect(kind).toBe("index");
        expect(entries).toStrictEqual([{ lastmod: undefined, loc: "https://example.test/a.xml" }]);
    });

    it("takes a file with many opening tags and no closing ones in one pass", () => {
        const started = Date.now();
        const { entries } = parseSitemapEntries(`<urlset>${"<url><loc>https://example.test/x</loc>".repeat(40_000)}</urlset>`);

        expect(Date.now() - started).toBeLessThan(500);
        expect(entries.length).toBeLessThanOrEqual(40_000);
    });
});
