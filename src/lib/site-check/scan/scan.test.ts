import { describe, expect, it } from "vitest";

import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { checkPages, coverage, exactUrlKey, identityOf, isReadPage, urlKey } from "@/lib/site-check/scan/scan";

describe("isReadPage", () => {
    it("counts the pages whose text was read, and not the probes, robots.txt, sitemap files, status checks and the user list", () => {
        const roles = ["legal", "navigation", "pinned", "probe", "robots", "sample", "sitemap", "sitemap-url", "start", "wordpress-users"] as const;

        expect(roles.filter((role) => isReadPage(page("", { role })))).toStrictEqual(["legal", "navigation", "pinned", "sample", "start"]);
        expect(isReadPage(page(""))).toBe(true);
    });
});

describe("coverage", () => {
    it("counts a page once when two navigation links end on the same page", () => {
        const { complete, untested } = coverage(
            scan([pageAt("/", goodHtml()), pageAt("/home", goodHtml(), { finalUrl: `${ORIGIN}/` }), pageAt("/start/", goodHtml(), { finalUrl: `${ORIGIN}/` })]),
        );

        expect(complete.map((entry) => entry.url)).toStrictEqual([`${ORIGIN}/`]);
        expect(untested).toStrictEqual([]);
    });

    it("judges a pinned page as content, and names one the deadline cut as not tested", () => {
        const result = coverage(
            scan([pageAt("/", goodHtml()), pageAt("/preise", goodHtml(), { role: "pinned" })], {
                incomplete: [{ reason: "deadline", role: "pinned", url: `${ORIGIN}/kontakt` }],
            }),
        );

        expect(result.complete.map((entry) => entry.url)).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/preise`]);
        expect(result).toMatchObject({ reason: "deadline", untested: [`${ORIGIN}/kontakt`] });
    });

    it("sets a page cut at the size limit aside, with the reason", () => {
        const result = coverage(scan([pageAt("/", goodHtml()), pageAt("/a", goodHtml(), { truncated: true })]));

        expect(result).toMatchObject({ reason: "truncated", untested: [`${ORIGIN}/a`] });
        expect(result.complete).toHaveLength(1);
    });

    it("leaves a sample page that was cut out of the judging without making any rule not tested", () => {
        const result = coverage(
            scan([
                pageAt("/", goodHtml()),
                pageAt("/a", goodHtml(), { role: "sample", truncated: true }),
                pageAt("/b", `${goodHtml()}<a href="/x`, { role: "sample" }),
            ]),
        );

        expect(result.untested).toStrictEqual([]);
        expect(result.complete.map((entry) => entry.url)).toStrictEqual([`${ORIGIN}/`]);
    });

    it("sets a page aside when its markup breaks off in the middle of a tag or comment", () => {
        for (const body of [`${goodHtml()}<!-- offen`, `${goodHtml()}<a href="/x`]) {
            const result = coverage(scan([pageAt("/", body)]));

            expect(result).toMatchObject({ complete: [], reason: "malformed", untested: [`${ORIGIN}/`] });
        }
    });

    it("sets everything aside when the start page did not answer with HTML", () => {
        expect(coverage(scan([pageAt("/", "", { status: 503 })]))).toMatchObject({ complete: [], reason: "start-page" });
        expect(coverage(scan([page("{}", { headers: { "content-type": "application/json" } })]))).toMatchObject({ complete: [], reason: "start-page" });
    });
});

describe("checkPages", () => {
    it("judges the pages that are complete and reports one not-tested result for the rest", () => {
        const results = checkPages(scan([pageAt("/", goodHtml()), pageAt("/a", goodHtml(), { truncated: true })]), (entry) => {
            return { url: entry.finalUrl };
        });

        expect(results.map((entry) => entry.state)).toStrictEqual(["found", "not-tested"]);
        expect(results[1]?.values).toMatchObject({ count: 1, reason: "truncated", url: `${ORIGIN}/a` });
    });
});

/*
 * The page list's key in the service (`apps/service/lunora/lib/page-key.ts`) is this one; both suites assert the same fixtures.
 * Change both together.
 */
describe("urlKey", () => {
    it.each([
        ["https://example.de/p1", "example.de/p1"],
        ["http://example.de/p1", "example.de/p1"],
        ["https://www.example.de/p1/", "example.de/p1"],
        ["https://WWW.Example.DE/p1//", "example.de/p1"],
        ["https://example.de/p1?a=1#fragment", "example.de/p1?a=1"],
        ["https://example.de/", "example.de"],
        ["https://example.de", "example.de"],
        ["https://example.de/p1?locale=de", "example.de/p1"],
        ["https://example.de/p1?LANG=en-GB&a=1", "example.de/p1?a=1"],
        ["https://example.de/p1?a=1&hl=de&b=%20x", "example.de/p1?a=1&b=%20x"],
        ["https://example.de/p1?language=de_AT&l=fr", "example.de/p1"],
        ["https://example.de/p1?page=2", "example.de/p1?page=2"],
        ["https://example.de/p1?id=7&q=de", "example.de/p1?id=7&q=de"],
        ["https://example.de/p1?l=123", "example.de/p1?l=123"],
        ["https://example.de/p1?lang=", "example.de/p1?lang="],
    ])("%s is %s", (address, key) => {
        expect(urlKey(address)).toBe(key);
    });

    it("is undefined for text that is not an address", () => {
        expect(urlKey("/not-a-url")).toBeUndefined();
    });

    it("keeps the whole query where a language version is a page of its own", () => {
        expect(exactUrlKey("https://example.de/p1?locale=de")).toBe("example.de/p1?locale=de");
        expect(exactUrlKey("https://www.example.de/p1/?a=1#x")).toBe("example.de/p1?a=1");
        expect(exactUrlKey("/not-a-url")).toBeUndefined();
    });
});

describe("identityOf", () => {
    const withCanonical = (path: string, canonical: string | undefined) =>
        pageAt(path, `<html><head>${canonical === undefined ? "" : `<link rel="canonical" href="${canonical}">`}</head><body></body></html>`, {
            role: "sample",
        });

    it("is the address without its language switch", () => {
        expect(identityOf(withCanonical("/p?locale=de", undefined))).toBe("example.test/p");
    });

    it("follows a canonical address of the same site and path, which names the page behind a query the list does not know", () => {
        expect(identityOf(withCanonical("/p?sprache=de", `${ORIGIN}/p`))).toBe("example.test/p");
        expect(identityOf(withCanonical("/p?sprache=de", "/p/"))).toBe("example.test/p");
    });

    it("keeps a page that says it is itself, and a query that selects content", () => {
        expect(identityOf(withCanonical("/p?page=2", `${ORIGIN}/p?page=2`))).toBe("example.test/p?page=2");
        expect(identityOf(withCanonical("/p?page=2", undefined))).toBe("example.test/p?page=2");
    });

    it("ignores a canonical address on another path or another site, so a site that points every page at its start page keeps its pages apart", () => {
        expect(identityOf(withCanonical("/a", `${ORIGIN}/`))).toBe("example.test/a");
        expect(identityOf(withCanonical("/a", "https://other.test/a"))).toBe("example.test/a");
        expect(identityOf(withCanonical("/a", "javascript:void(0)"))).toBe("example.test/a");
    });
});

describe("coverage of a page that was read under two addresses", () => {
    it("counts a page and its language variant once, and a page of another query twice", () => {
        const { complete } = coverage(
            scan([
                pageAt("/", goodHtml()),
                pageAt("/a", goodHtml(), { role: "sample" }),
                pageAt("/a?locale=de", goodHtml(), { role: "sample" }),
                pageAt("/a?page=2", goodHtml(), { role: "sample" }),
            ]),
        );

        expect(complete.map((entry) => entry.url)).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/a`, `${ORIGIN}/a?page=2`]);
    });
});
