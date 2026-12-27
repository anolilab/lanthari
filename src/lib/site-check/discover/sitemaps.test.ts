import { describe, expect, it } from "vitest";

import { inventoryFromSitemap } from "@/lib/site-check/discover/inventory";
import type { FileText } from "@/lib/site-check/discover/sitemaps";
import { discoverSitemaps } from "@/lib/site-check/discover/sitemaps";
import { isOnSite } from "@/lib/site-check/scan/scan";

const LIMITS = { depth: 3, files: 50, urls: 10_000, wave: 8 };
const BASE = "https://example.test";

const urlset = (...locs: string[]): string => `<urlset>${locs.map((loc) => `<url><loc>${loc}</loc></url>`).join("")}</urlset>`;
const index = (...locs: string[]): string => `<sitemapindex>${locs.map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`).join("")}</sitemapindex>`;

const filesOf =
    (files: Record<string, string>, asked: string[] = []) =>
    async (url: string): Promise<FileText | undefined> => {
        asked.push(url);

        return files[url] === undefined ? undefined : { text: files[url], truncated: false };
    };

const discover = async (files: Record<string, string>, first = [`${BASE}/sitemap.xml`], limits = LIMITS, asked: string[] = []) =>
    discoverSitemaps({ first, isOnSite: (url) => isOnSite(url, "example.test"), limits, readFile: filesOf(files, asked) });

describe("discoverSitemaps", () => {
    it("reads an index with two levels of index files below it", async () => {
        const asked: string[] = [];
        const found = await discover(
            {
                [`${BASE}/a.xml`]: urlset(`${BASE}/a1`, `${BASE}/a2`),
                [`${BASE}/b.xml`]: index(`${BASE}/c.xml`),
                [`${BASE}/c.xml`]: urlset(`${BASE}/c1`),
                [`${BASE}/sitemap.xml`]: index(`${BASE}/a.xml`, `${BASE}/b.xml`),
            },
            undefined,
            LIMITS,
            asked,
        );

        expect(found.entries.map((entry) => entry.url)).toStrictEqual([`${BASE}/a1`, `${BASE}/a2`, `${BASE}/c1`]);
        expect(found.truncated).toBe(false);
        expect(asked).toHaveLength(4);
    });

    it("stops at the depth limit and says the list is cut", async () => {
        const found = await discover({
            [`${BASE}/l2.xml`]: index(`${BASE}/l3.xml`),
            [`${BASE}/l3.xml`]: index(`${BASE}/l4.xml`),
            [`${BASE}/l4.xml`]: urlset(`${BASE}/deep`),
            [`${BASE}/sitemap.xml`]: index(`${BASE}/l2.xml`),
        });

        expect(found.entries).toStrictEqual([]);
        expect(found.truncated).toBe(true);
    });

    it("keeps only addresses on the site (with or without www), each once, with their lastmod", async () => {
        const found = await discover({
            [`${BASE}/sitemap.xml`]: `<urlset>
                <url><loc>${BASE}/a</loc><lastmod>2026-01-02</lastmod></url>
                <url><loc>https://www.example.test/a#top</loc></url>
                <url><loc>https://other.test/x</loc></url>
                <url><loc>ftp://example.test/y</loc></url>
                <url><loc>${BASE}/b</loc><lastmod>not a date</lastmod></url>
            </urlset>`,
        });

        expect(found.entries).toStrictEqual([
            { lastmod: "2026-01-02", url: `${BASE}/a` },
            { lastmod: undefined, url: `${BASE}/b` },
        ]);
    });

    it("does not read a file twice or follow a loop", async () => {
        const asked: string[] = [];

        await discover(
            { [`${BASE}/a.xml`]: index(`${BASE}/sitemap.xml`), [`${BASE}/sitemap.xml`]: index(`${BASE}/sitemap.xml`, `${BASE}/a.xml`) },
            undefined,
            LIMITS,
            asked,
        );

        expect(asked).toStrictEqual([`${BASE}/sitemap.xml`, `${BASE}/a.xml`]);
    });

    it("caps the addresses at 10,000 and says it is cut when there are 10,001", async () => {
        const locs = Array.from({ length: 10_001 }, (_value, number) => `${BASE}/p/${String(number)}`);
        const found = await discover({ [`${BASE}/sitemap.xml`]: urlset(...locs) });

        expect(found.entries).toHaveLength(10_000);
        expect(found.truncated).toBe(true);
    });

    it("is not cut when there are exactly 10,000", async () => {
        const locs = Array.from({ length: 10_000 }, (_value, number) => `${BASE}/p/${String(number)}`);
        const found = await discover({ [`${BASE}/sitemap.xml`]: urlset(...locs) });

        expect(found.entries).toHaveLength(10_000);
        expect(found.truncated).toBe(false);
    });

    it("caps the files at 50 and says the list is cut", async () => {
        const children = Array.from({ length: 60 }, (_value, number) => `${BASE}/s${String(number)}.xml`);
        const files: Record<string, string> = { [`${BASE}/sitemap.xml`]: index(...children) };

        for (const [number, child] of children.entries()) {
            files[child] = urlset(`${BASE}/c${String(number)}`);
        }

        const asked: string[] = [];
        const found = await discover(files, undefined, LIMITS, asked);

        expect(asked).toHaveLength(50);
        expect(found.entries).toHaveLength(49);
        expect(found.truncated).toBe(true);
    });

    it("says the list is cut when a file was cut at the size limit, and skips a file that did not answer", async () => {
        const found = await discoverSitemaps({
            first: [`${BASE}/a.xml`, `${BASE}/missing.xml`],
            isOnSite: () => true,
            limits: LIMITS,
            readFile: async (url) => (url.endsWith("a.xml") ? { text: urlset(`${BASE}/x`), truncated: true } : undefined),
        });

        expect(found.entries).toHaveLength(1);
        expect(found.truncated).toBe(true);
    });
});

describe("inventoryFromSitemap", () => {
    const isPathAllowed = (path: string): boolean => !path.startsWith("/private");

    it("drops files that are not pages and what robots.txt disallows, and gives each address its section", () => {
        const { entries, truncated } = inventoryFromSitemap(
            [
                { url: `${BASE}/blog/1-erster` },
                { url: `${BASE}/files/report.pdf` },
                { url: `${BASE}/private/x` },
                { url: `${BASE}/blog/1-erster/` },
                { lastmod: "2026-02-02", url: `${BASE}/about` },
            ],
            isPathAllowed,
        );

        expect(entries).toStrictEqual([
            { lastmod: undefined, section: "/blog/:id", url: `${BASE}/blog/1-erster` },
            { lastmod: "2026-02-02", section: "/", url: `${BASE}/about` },
        ]);
        expect(truncated).toBe(false);
    });

    it("does not read a file an index names when the test of the file refuses it, says so, and still reads the files it was started from", async () => {
        const asked: string[] = [];
        const closed: string[] = [];
        const found = await discoverSitemaps({
            first: [`${BASE}/privat/sitemap.xml`],
            isChildAllowed: async (url) => !url.includes("/privat/"),
            isOnSite: (url) => isOnSite(url, "example.test"),
            limits: LIMITS,
            onChildClosed: (url) => {
                closed.push(url);
            },
            readFile: filesOf(
                {
                    [`${BASE}/open.xml`]: urlset(`${BASE}/a1`),
                    [`${BASE}/privat/child.xml`]: urlset(`${BASE}/secret`),
                    [`${BASE}/privat/sitemap.xml`]: index(`${BASE}/open.xml`, `${BASE}/privat/child.xml`),
                },
                asked,
            ),
        });

        expect(asked).toStrictEqual([`${BASE}/privat/sitemap.xml`, `${BASE}/open.xml`]);
        expect(closed).toStrictEqual([`${BASE}/privat/child.xml`]);
        expect(found.entries.map((entry) => entry.url)).toStrictEqual([`${BASE}/a1`]);
    });
});
