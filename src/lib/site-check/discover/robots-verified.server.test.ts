import { describe, expect, it } from "vitest";

import { page, resolve, robots, serve } from "@/lib/site-check/discover/robots-fixture";
import { FULL_SCAN, scanSite } from "@/lib/site-check/fetch.server";

/**
 * A verified check reads the start page, the navigation, the legal and the pinned pages whatever robots.txt says of them, and so does a plan's check: these are the
 * requests of a scan without the free check's flag, listed in full. They must not change with the free check's rules (`robots-strict.server.test.ts`).
 */

const BASE = "https://example.test";

const SITE = {
    [`${BASE}/`]: page("Start", [
        ["/leistungen", "Leistungen"],
        ["/intern", "Intern"],
        ["/impressum", "Impressum"],
        ["/datenschutz", "Datenschutz"],
    ]),
    [`${BASE}/datenschutz`]: page("Datenschutz"),
    [`${BASE}/impressum`]: page("Impressum"),
    [`${BASE}/intern`]: page("Intern"),
    [`${BASE}/leistungen`]: page("Leistungen"),
    [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /intern\nDisallow: /impressum\n"),
    [`${BASE}/sitemap.xml`]: {
        body: `<urlset><url><loc>${BASE}/blog/a</loc></url><url><loc>${BASE}/blog/b</loc></url></urlset>`,
        headers: { "content-type": "application/xml" },
    },
    [`${BASE}/blog/a`]: page("A"),
    [`${BASE}/blog/b`]: page("B"),
};

const callsOf = async (profile: typeof FULL_SCAN): Promise<string[]> => {
    const { calls, transport } = serve(SITE);

    await scanSite(BASE, { resolve, transport }, profile);

    return [...calls].sort();
};

describe("the requests of a scan without the free check's flag", () => {
    it("are the same for a full scan, whatever robots.txt closes", async () => {
        expect(await callsOf({ ...FULL_SCAN, pinned: ["/intern"] })).toMatchInlineSnapshot(`
          [
            "GET http://example.test/",
            "GET https://example.test/",
            "GET https://example.test/datenschutz",
            "GET https://example.test/favicon.ico",
            "GET https://example.test/impressum",
            "GET https://example.test/intern",
            "GET https://example.test/leistungen",
            "GET https://example.test/pruefung-seite-nicht-vorhanden",
            "GET https://example.test/robots.txt",
            "GET https://example.test/sitemap.xml",
            "GET https://www.example.test/",
            "HEAD https://example.test/blog/a",
            "HEAD https://example.test/blog/b",
          ]
        `);
    });

    it("are the same for a plan of 20 pages and of 60 pages", async () => {
        expect(await callsOf({ ...FULL_SCAN, sample: { budget: 20 } })).toMatchInlineSnapshot(`
          [
            "GET http://example.test/",
            "GET https://example.test/",
            "GET https://example.test/blog/a",
            "GET https://example.test/blog/b",
            "GET https://example.test/datenschutz",
            "GET https://example.test/favicon.ico",
            "GET https://example.test/impressum",
            "GET https://example.test/intern",
            "GET https://example.test/leistungen",
            "GET https://example.test/pruefung-seite-nicht-vorhanden",
            "GET https://example.test/robots.txt",
            "GET https://example.test/sitemap.xml",
            "GET https://www.example.test/",
          ]
        `);
        expect(await callsOf({ ...FULL_SCAN, sample: { budget: 60 } })).toMatchInlineSnapshot(`
          [
            "GET http://example.test/",
            "GET https://example.test/",
            "GET https://example.test/blog/a",
            "GET https://example.test/blog/b",
            "GET https://example.test/datenschutz",
            "GET https://example.test/favicon.ico",
            "GET https://example.test/impressum",
            "GET https://example.test/intern",
            "GET https://example.test/leistungen",
            "GET https://example.test/pruefung-seite-nicht-vorhanden",
            "GET https://example.test/robots.txt",
            "GET https://example.test/sitemap.xml",
            "GET https://example.test/sitemap_index.xml",
            "GET https://www.example.test/",
          ]
        `);
    });
});
