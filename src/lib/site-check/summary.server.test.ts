import { describe, expect, it } from "vitest";

import { NO_REPORT } from "@/lib/site-check/links/fixtures";
import linksAddress from "@/lib/site-check/links/marker";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { judgedAddresses, summariseScan } from "@/lib/site-check/summary.server";

const START = '<html lang="de"><head><title>Start</title></head><body><h1>Start</h1></body></html>';

describe("judgedAddresses and the links of a page", () => {
    const pages = [pageAt("/", START), pageAt("/a", START), pageAt("/b", START)];
    const linkCheck = (covered: Record<string, boolean>) => {
        return {
            checked: 3,
            excluded: 0,
            notAsked: 0,
            pages: Object.entries(covered).map(([path, isCovered]) => {
                return { broken: [], isCovered, page: `${ORIGIN}${path}` };
            }),
            report: NO_REPORT,
            unanswered: 0,
            unclear: 0,
        };
    };

    it("lists the links of a page only when every address chosen for it was answered, after the pages", () => {
        const judged = judgedAddresses(scan(pages, { linkCheck: linkCheck({ "/": true, "/a": false, "/b": true }) }));

        expect(judged).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/a`, `${ORIGIN}/b`, linksAddress(`${ORIGIN}/`), linksAddress(`${ORIGIN}/b`)]);
    });

    it("lists no address for links in a check without a link check, so the free check judges none", () => {
        expect(judgedAddresses(scan(pages))).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/a`, `${ORIGIN}/b`]);
    });
});

describe("summariseScan and the facts of the pages", () => {
    it("carries the facts of the pages for a scan with a page list, and none for one without", () => {
        const pages = [pageAt("/", START)];
        const inventory = { attempted: [], read: [], source: "sitemap" as const, truncated: false, urls: [] };

        expect(summariseScan(scan(pages, { inventory }), []).pageFacts?.pages.map((entry) => [entry.url, entry.title])).toStrictEqual([
            [`${ORIGIN}/`, "Start"],
        ]);
        expect(summariseScan(scan(pages), []).pageFacts).toBeUndefined();
    });
});
