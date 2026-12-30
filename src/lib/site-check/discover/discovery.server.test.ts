/* eslint-disable unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy */
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import type { Resolver, SampleProfile, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { FULL_SCAN, scanSite } from "@/lib/site-check/fetch.server";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import { summariseScan } from "@/lib/site-check/summary.server";

/** No test here touches the network: a fake transport serves a small site, and every page is HTML unless a route says otherwise. */

const BASE = "https://example.test";
const NUMBERED_FILE = /\/s\d+\.xml$/;
const HTML = { "content-type": "text/html" };
const resolveAddress: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

interface Route {
    body?: Buffer | string;
    delayMs?: number;
    hang?: boolean;
    headers?: Record<string, string>;
    status?: number;
}

const untilAbort = (signal: AbortSignal): Promise<never> =>
    new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
            reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
        });
    });

const serve = (routes: (request: TransportRequest) => Route | undefined): { calls: string[]; transport: Transport } => {
    const calls: string[] = [];
    const transport: Transport = async (request) => {
        calls.push(`${request.method} ${request.url.href}`);

        const route = routes(request);

        if (route?.hang) {
            return untilAbort(request.signal);
        }

        await new Promise<void>((resolve) => {
            setTimeout(resolve, route?.delayMs ?? 1);
        });

        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(route?.body ?? "");
            })(),
            headers: route?.headers ?? {},
            status: route?.status ?? (route ? 200 : 404),
        };

        return response;
    };

    return { calls, transport };
};

const page = (title: string, links: string[] = []): Route => {
    return {
        body: `<html><head><title>${title}</title></head><body><main><h1>${title}</h1>${links.map((link) => `<a href="${link}">${link}</a>`).join("")}</main></body></html>`,
        headers: HTML,
    };
};

const urlset = (...paths: string[]): string => `<urlset>${paths.map((path) => `<url><loc>${BASE}${path}</loc></url>`).join("")}</urlset>`;

const SITEMAP_SITE = {
    blog: Array.from({ length: 12 }, (_value, number) => `/blog/${String(number + 1)}-beitrag`),
    docs: Array.from({ length: 4 }, (_value, number) => `/docs/seite-${String(number)}`),
    shop: Array.from({ length: 8 }, (_value, number) => `/shop/artikel-${String(number)}`),
};
const ALL = [...SITEMAP_SITE.blog, ...SITEMAP_SITE.shop, ...SITEMAP_SITE.docs];

const sitemapSite = (extra: (request: TransportRequest) => Route | undefined = () => undefined) =>
    serve((request) => {
        const { pathname } = request.url;

        if (pathname === "/") {
            return page("Start");
        }

        if (pathname === "/robots.txt") {
            return { body: `User-agent: *\nDisallow: /private\nSitemap: ${BASE}/sitemap.xml\n` };
        }

        if (pathname === "/sitemap.xml") {
            return { body: urlset(...ALL, "/private/secret", "/impressum") };
        }

        return extra(request) ?? (pathname === "/impressum" || ALL.includes(pathname) ? page(pathname) : undefined);
    });

const scan = async (site: ReturnType<typeof serve>, sample: SampleProfile | undefined, options: { deadlineMs?: number } = {}) =>
    scanSite(BASE, { ...options, resolve: resolveAddress, transport: site.transport }, { ...FULL_SCAN, sample });

const roleUrls = (result: Awaited<ReturnType<typeof scan>>, role: string): string[] =>
    result.pages.filter((entry) => entry.role === role).map((entry) => entry.url.replace(BASE, ""));

describe("reading a sample of the sitemap", () => {
    it("reads one page of each section, and keeps to the budget", async () => {
        const site = sitemapSite();
        const result = await scan(site, { budget: 3 });

        // The start page does not count against the budget; its section is covered, so the three go to the three other sections.
        expect(roleUrls(result, "sample")).toHaveLength(3);
        expect(new Set(roleUrls(result, "sample").map((path) => path.split("/", 2)[1]))).toStrictEqual(new Set(["blog", "docs", "shop"]));
        expect(result.inventory?.source).toBe("sitemap");
        expect(result.notReached).toStrictEqual([]);
    });

    it("lists the pages read in address order, not in the order the answers came", async () => {
        const site = sitemapSite(({ url }) => (url.pathname.startsWith("/blog") ? { ...page(url.pathname), delayMs: 30 } : undefined));
        const result = await scan(site, { budget: 15 });

        const read = result.inventory?.read ?? [];

        expect(read).toStrictEqual([...read].sort((a, b) => a.localeCompare(b, "en")));
    });

    it("lists every page of the sitemap as known, with its section, and says which were read", async () => {
        const site = sitemapSite();
        const result = await scan(site, { budget: 10 });
        const { inventory } = result;

        expect(inventory?.urls).toHaveLength(ALL.length + 2);
        expect(new Set(inventory?.urls.map((entry) => entry.section))).toStrictEqual(new Set(["/", "/blog/:id", "/docs/:id", "/shop/:id"]));
        // The start page and ten pages of the budget.
        expect(inventory?.read).toHaveLength(11);
        // Every address read is in the list.
        expect(inventory?.read.every((url) => inventory.urls.some((entry) => entry.url === url))).toBe(true);
        expect(roleUrls(result, "start")).toStrictEqual(["/"]);
    });

    it("never reads or lists a page robots.txt disallows, though the sitemap names it", async () => {
        const site = sitemapSite();
        const result = await scan(site, { budget: 40 });

        expect(site.calls.some((call) => call.includes("/private"))).toBe(false);
        expect(result.inventory?.urls.some((entry) => entry.url.includes("/private"))).toBe(false);
        expect(result.sitemapUrls).toContain(`${BASE}/private/secret`);
    });

    it("gives the same sample every time for the same site", async () => {
        const first = await scan(sitemapSite(), { budget: 9 });
        const second = await scan(sitemapSite(), { budget: 9 });

        expect(roleUrls(second, "sample")).toStrictEqual(roleUrls(first, "sample"));
        expect(second.inventory).toStrictEqual(first.inventory);
    });

    it("reads the rotation after the section pages, and drops what is off the site, disallowed or twice", async () => {
        const site = sitemapSite();
        const rotation = [
            `${BASE}/shop/artikel-7`,
            "https://other.test/x",
            `${BASE}/private/secret`,
            `${BASE}/shop/artikel-7`,
            `${BASE}/docs/seite-3`,
            `${BASE}/blog/12-beitrag`,
        ];
        const result = await scan(site, { budget: 8, rotation });
        const sample = roleUrls(result, "sample");

        // Budget 8: eight sample pages besides the start page. At most half (4) go to sections, the rest follow the rotation in its order.
        expect(sample).toHaveLength(8);
        expect(
            sample
                .slice(0, 3)
                .map((path) => path.split("/", 2)[1] ?? "")
                .sort((a, b) => a.localeCompare(b)),
        ).toStrictEqual(["blog", "docs", "shop"]);
        expect(sample).toStrictEqual(expect.arrayContaining(["/shop/artikel-7", "/docs/seite-3", "/blog/12-beitrag"]));
        expect(site.calls.some((call) => call.includes("other.test") || call.includes("/private"))).toBe(false);
    });

    it("spreads the status checks over the sections of a larger check, not the first twenty", async () => {
        const many = [
            ...Array.from({ length: 40 }, (_value, number) => `/blog/${String(number + 1)}-beitrag`),
            ...Array.from({ length: 40 }, (_value, number) => `/shop/artikel-${String(number)}`),
            ...Array.from({ length: 40 }, (_value, number) => `/docs/seite-${String(number)}`),
        ];
        const site = serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/sitemap.xml") {
                return { body: urlset(...many) };
            }

            return many.includes(pathname) ? page(pathname) : undefined;
        });
        const result = await scan(site, { budget: 21 });
        const checked = roleUrls(result, "sitemap-url").map((path) => path.split("/", 2)[1]);

        expect(checked).toHaveLength(20);
        expect(new Set(checked)).toStrictEqual(new Set(["blog", "docs", "shop"]));
    });

    it("asks for the status only of pages the sample does not read", async () => {
        const result = await scan(sitemapSite(), { budget: 12, rotation: [`${BASE}/shop/artikel-7`, `${BASE}/docs/seite-3`] });
        const statusChecked = roleUrls(result, "sitemap-url");

        expect(statusChecked.length).toBeGreaterThan(0);
        expect(statusChecked.filter((path) => roleUrls(result, "sample").includes(path))).toStrictEqual([]);
    });

    it("lists pages the deadline kept from being read as not reached, and does not report them as failed requests", async () => {
        const site = sitemapSite(({ url }) => (url.pathname.startsWith("/shop") || url.pathname.startsWith("/docs") ? { hang: true } : undefined));
        const result = await scan(site, { budget: 12 }, { deadlineMs: 150 });

        expect(result.notReached?.length).toBeGreaterThan(0);
        expect(result.notReached?.some((url) => url.includes("/shop/") || url.includes("/docs/"))).toBe(true);
        expect(result.incomplete?.some((entry) => entry.role === "sample")).toBe(false);
        expect(result.inventory?.read.some((url) => url.includes("/shop/"))).toBe(false);
    });

    it("keeps a page that answered with an error as read, and one that failed out of the read list", async () => {
        const site = sitemapSite(({ url }) => (url.pathname === "/shop/artikel-0" ? { status: 500 } : undefined));
        const result = await scan(site, { budget: 40 });

        expect(result.inventory?.read).toContain(`${BASE}/shop/artikel-0`);
        expect(result.pages.find((entry) => entry.role === "sample" && entry.url.endsWith("/shop/artikel-0"))).toMatchObject({ role: "sample", status: 500 });
    });

    it("counts the pages the check knows, read, did not reach and the sections, with the read pages part of the known ones", async () => {
        const site = sitemapSite(({ url }) => (url.pathname.startsWith("/shop") ? { hang: true } : undefined));
        const result = await scan(site, { budget: 30 }, { deadlineMs: 300 });
        const { pages } = summariseScan(result, []);

        expect(pages.known).toBe(ALL.length + 2);
        expect(pages.read).toBeGreaterThan(0);
        expect(pages.read).toBeLessThanOrEqual(pages.known);
        expect(pages.notReached).toBe(result.notReached?.length);
        expect(pages.notReached).toBeGreaterThan(0);
        expect(pages.sections).toBe(4);
    });

    it("lists as attempted the pages it read, the ones that did not answer and the rotation addresses it cannot use, and not the ones the budget left over", async () => {
        const site = sitemapSite(({ url }) => (url.pathname === "/docs/seite-0" ? { hang: true } : undefined));
        const rotation = [
            "https://other.test/x",
            `${BASE}/private/secret`,
            `${BASE}/docs/seite-0`,
            `${BASE}/gone/forever`,
            `${BASE}/shop/artikel-3`,
            `${BASE}/shop/artikel-4`,
        ];
        const result = await scan(site, { budget: 3, rotation }, { deadlineMs: 300 });
        const attempted = result.inventory?.attempted ?? [];

        // Off the site, disallowed and not on the list at all: never readable, so they must not stay at the head of the rotation.
        expect(attempted).toStrictEqual(expect.arrayContaining(["https://other.test/x", `${BASE}/private/secret`, `${BASE}/gone/forever`]));
        // Every page it read, and one it asked for that never answered.
        expect(attempted).toStrictEqual(expect.arrayContaining(result.inventory?.read ?? []));
        expect(attempted).toContain(`${BASE}/docs/seite-0`);
        // Pages of the rotation that the budget did not reach are still waiting.
        expect(attempted).not.toContain(`${BASE}/shop/artikel-4`);
        expect([...attempted]).toStrictEqual([...attempted].sort((a, b) => (a < b ? -1 : Number(a > b))));
    });

    it("with the sections-only option reads one page per section, largest section first, and nothing else", async () => {
        const site = sitemapSite();
        const result = await scan(site, { budget: 40, onlySections: true });

        expect(roleUrls(result, "sample").map((path) => path.split("/", 2)[1])).toStrictEqual(["blog", "shop", "docs", "impressum"].slice(0, 3));
    });

    it("takes a page of a kind, not one of each name, when a first segment has many single pages", async () => {
        const cities = Array.from({ length: 12 }, (_value, number) => `/staedte/stadt${String.fromCodePoint(97 + number)}`);
        const site = serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/sitemap.xml") {
                return { body: urlset(...cities, "/blog/a1", "/docs/b1") };
            }

            return pathname === "/robots.txt" ? undefined : page(pathname);
        });
        const result = await scan(site, { budget: 3 });

        expect(new Set(result.inventory?.urls.map((entry) => entry.section))).toStrictEqual(new Set(["/", "/blog/:id", "/docs/:id", "/staedte/:slug"]));
        expect(roleUrls(result, "sample")).toHaveLength(3);
        expect(roleUrls(result, "sample").filter((path) => path.startsWith("/staedte"))).toHaveLength(1);
    });

    it("reads no sample without a sample profile, but still lists the pages", async () => {
        const result = await scan(sitemapSite(), undefined);

        expect(roleUrls(result, "sample")).toStrictEqual([]);
        expect(result.inventory?.urls).toHaveLength(ALL.length + 2);
    });
});

describe("reading the sitemap files", () => {
    it("reads gzip files and index files below index files, and leaves off-site entries out", async () => {
        const files: Record<string, Buffer | string> = {
            "/one.xml.gz": gzipSync(urlset("/g1", "/g2")),
            "/robots.txt": `User-agent: *\nSitemap: ${BASE}/sitemap_index.xml\n`,
            "/sitemap_index.xml": `<sitemapindex><sitemap><loc>${BASE}/one.xml.gz</loc></sitemap><sitemap><loc>${BASE}/two.xml</loc></sitemap><sitemap><loc>https://other.test/x.xml</loc></sitemap></sitemapindex>`,
            "/three.xml": `<urlset><url><loc>${BASE}/t1</loc></url><url><loc>https://other.test/off</loc></url></urlset>`,
            "/two.xml": `<sitemapindex><sitemap><loc>${BASE}/three.xml</loc></sitemap></sitemapindex>`,
        };
        const site = serve((request) => {
            if (request.url.pathname === "/") {
                return page("Start");
            }

            const body = files[request.url.pathname];

            return body === undefined ? undefined : { body, headers: request.url.pathname.endsWith(".gz") ? { "content-type": "application/gzip" } : {} };
        });
        const result = await scan(site, { budget: 1 });

        expect(result.sitemapUrls).toStrictEqual([`${BASE}/g1`, `${BASE}/g2`, `${BASE}/t1`]);
        expect(site.calls.some((call) => call.includes("other.test"))).toBe(false);
        expect(result.sitemapTruncated).toBe(false);
    });

    it("finds a gzip file by its first bytes, not by its name", async () => {
        const site = serve((request) => {
            if (request.url.pathname === "/") {
                return page("Start");
            }

            return request.url.pathname === "/sitemap.xml" ? { body: gzipSync(urlset("/z1")) } : undefined;
        });
        const result = await scan(site, undefined);

        expect(result.sitemapUrls).toStrictEqual([`${BASE}/z1`]);
    });

    it("records a file that claims to be gzip and is not as unreadable, and goes on", async () => {
        const site = serve((request) => {
            if (request.url.pathname === "/") {
                return page("Start");
            }

            return request.url.pathname === "/sitemap.xml" ? { body: Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x01, 0x02, 0x03]) } : undefined;
        });
        const result = await scan(site, undefined);

        expect(result.sitemapUrls).toStrictEqual([]);
        expect(result.incomplete).toStrictEqual([{ reason: "error", role: "sitemap", url: `${BASE}/sitemap.xml` }]);
        expect(roleUrls(result, "start")).toStrictEqual(["/"]);
    });

    it("tries /sitemap_index.xml too when robots.txt names no sitemap, for a check of a plan above the free check", async () => {
        const site = serve((request) => {
            if (request.url.pathname === "/") {
                return page("Start");
            }

            return request.url.pathname === "/sitemap_index.xml" ? { body: urlset("/from-index") } : undefined;
        });
        const result = await scan(site, { budget: 21 });

        expect(site.calls).toContain(`GET ${BASE}/sitemap.xml`);
        expect(result.sitemapUrls).toStrictEqual([`${BASE}/from-index`]);
    });

    it("says the list is cut when a gzip file unpacks to more than the size limit", async () => {
        const site = serve((request) => {
            if (request.url.pathname === "/") {
                return page("Start");
            }

            return request.url.pathname === "/sitemap.xml"
                ? { body: gzipSync(urlset(...Array.from({ length: 3000 }, (_value, number) => `/p/${String(number)}`))) }
                : undefined;
        });
        const result = await scanSite(BASE, { maxBodyBytes: 4000, resolve: resolveAddress, transport: site.transport }, FULL_SCAN);

        expect(result.sitemapTruncated).toBe(true);
        expect(result.sitemapUrls?.length).toBeGreaterThan(0);
        expect(result.sitemapUrls?.length).toBeLessThan(3000);
    });
});

describe("following links without a sitemap", () => {
    /** A site of nine pages in three sections that link to each other, a page that robots.txt disallows and a file. */
    const linkedSite = () =>
        serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/robots.txt") {
                return { body: "User-agent: *\nDisallow: /private\n" };
            }

            const pages: Record<string, string[]> = {
                "/": ["/blog/", "/shop/", "/impressum", "/private/area", "/report.pdf", "https://other.test/x", "/#top"],
                "/blog/": ["/blog/erster-langer-beitrag-hier", "/blog/zweiter-langer-beitrag-hier"],
                "/blog/erster-langer-beitrag-hier": ["/blog/", "/docs/start"],
                "/blog/zweiter-langer-beitrag-hier": [],
                "/docs/mehr": [],
                "/docs/start": ["/docs/mehr"],
                "/impressum": [],
                "/shop/": ["/shop/a"],
                "/shop/a": [],
            };

            const links = pages[pathname];

            return links === undefined ? undefined : page(pathname, links);
        });

    it("finds pages by their links, one section after another, within the budget", async () => {
        const site = linkedSite();
        const result = await scan(site, { budget: 6 });

        expect(result.inventory?.source).toBe("links");
        // Six pages from the list, besides the start page and the navigation pages it links to.
        expect(roleUrls(result, "sample")).toHaveLength(6);
        // The first pages read are the ones from which a new section is found.
        expect(result.inventory?.urls.some((entry) => entry.url === `${BASE}/blog/erster-langer-beitrag-hier`)).toBe(true);
    });

    it("never follows a disallowed page, another site, a file or a fragment", async () => {
        const site = linkedSite();
        const result = await scan(site, { budget: 40 });

        expect(site.calls.some((call) => call.includes("/private") || call.includes("other.test") || call.includes("report.pdf"))).toBe(false);
        expect(result.inventory?.urls.some((entry) => entry.url.includes("/private") || entry.url.includes("pdf"))).toBe(false);
        expect(result.inventory?.urls).toHaveLength(9);
    });

    it("reads the whole small site with a large budget, each page once", async () => {
        const site = linkedSite();
        const result = await scan(site, { budget: 40 });
        const reads = site.calls.filter(
            (call) => call.startsWith("GET https://example.test") && !call.includes("robots") && !call.includes("sitemap") && !call.includes("wp-json"),
        );

        expect(new Set(reads).size).toBe(reads.length);
        expect(result.inventory?.read).toHaveLength(9);
        expect(result.inventory?.urls).toHaveLength(9);
    });

    it("gives the same pages in the same order every time", async () => {
        const first = await scan(linkedSite(), { budget: 7 });
        const second = await scan(linkedSite(), { budget: 7 });

        expect(second.pages.map((entry) => entry.url)).toStrictEqual(first.pages.map((entry) => entry.url));
    });

    it("reads the rotation pages first when the list has them", async () => {
        const result = await scan(linkedSite(), { budget: 4, rotation: [`${BASE}/docs/mehr`] });

        expect(roleUrls(result, "sample")).toContain("/docs/mehr");
    });

    it("reads nothing more when the start page did not load", async () => {
        const site = serve(() => undefined);
        const result = await scan(site, { budget: 10 });

        expect(result.pages.filter((entry) => entry.role === "sample")).toStrictEqual([]);
    });
});

describe("what the free check and a caller without a budget read", () => {
    const BIG = Array.from({ length: 300 }, (_value, number) => `/p${String(number)}`);
    const bigSite = () =>
        serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/sitemap.xml") {
                return { body: urlset(...BIG) };
            }

            return BIG.includes(pathname) ? page(pathname) : undefined;
        });

    it("keeps 200 addresses, the first twenty for the status check and no second default sitemap, without a budget", async () => {
        const site = bigSite();
        const result = await scan(site, undefined);

        expect(result.sitemapUrls).toHaveLength(200);
        expect(result.sitemapTruncated).toBe(true);
        expect(roleUrls(result, "sitemap-url")).toStrictEqual(BIG.slice(0, 20));
        expect(site.calls.some((call) => call.includes("sitemap_index.xml"))).toBe(false);
    });

    it("does the same with the free check's twenty pages, and raises the caps above that", async () => {
        const free = await scan(bigSite(), { budget: 20 });
        const larger = bigSite();
        const more = await scan(larger, { budget: 21 });

        expect(free.sitemapUrls).toHaveLength(200);
        // The 200 addresses of the sitemap, and the start page, which the sitemap does not list.
        expect(free.inventory?.urls).toHaveLength(201);
        expect(more.sitemapUrls).toHaveLength(300);
        expect(more.sitemapTruncated).toBe(false);
        expect(larger.calls).toContain(`GET ${BASE}/sitemap_index.xml`);
    });

    it("reads at most five sitemap files in the free check and fifty in a larger one", async () => {
        const files = Array.from({ length: 60 }, (_value, number) => `${BASE}/s${String(number)}.xml`);
        const make = () =>
            serve((request) => {
                const { pathname } = request.url;

                if (pathname === "/") {
                    return page("Start");
                }

                if (pathname === "/robots.txt") {
                    return { body: files.map((file) => `Sitemap: ${file}`).join("\n") };
                }

                return pathname.startsWith("/s") && pathname.endsWith(".xml") ? { body: urlset(`/in${pathname.slice(2, -4)}`) } : undefined;
            });
        const free = make();
        const larger = make();

        await scan(free, { budget: 20 });
        await scan(larger, { budget: 30 });

        expect(free.calls.filter((call) => NUMBERED_FILE.test(call))).toHaveLength(5);
        expect(larger.calls.filter((call) => NUMBERED_FILE.test(call))).toHaveLength(50);
    });
});

describe("robots.txt of the site the check landed on", () => {
    it("reads no sitemap and no sample from another site that the start page redirects to", async () => {
        const site = serve((request) => {
            const { hostname, pathname } = request.url;

            if (hostname === "example.test") {
                return pathname === "/" ? { headers: { location: "https://other.test/" }, status: 302 } : undefined;
            }

            if (pathname === "/") {
                return page("Other", ["/a"]);
            }

            if (pathname === "/robots.txt") {
                return { body: "User-agent: *\nDisallow: /a\n" };
            }

            return pathname === "/sitemap.xml" ? { body: `<urlset><url><loc>https://other.test/b</loc></url></urlset>` } : page(pathname);
        });
        const result = await scan(site, { budget: 10 });

        expect(site.calls.some((call) => call.includes("other.test/sitemap") || call.includes("other.test/b"))).toBe(false);
        expect(roleUrls(result, "sample")).toStrictEqual([]);
        expect(result.sitemapUrls).toStrictEqual([]);
        expect(result.inventory?.urls.every((entry) => !entry.url.includes("/b"))).toBe(true);
    });

    it("reads robots.txt again from the host variant the start page landed on, and applies its rules", async () => {
        const site = serve((request) => {
            const { hostname, pathname } = request.url;

            if (hostname === "example.test") {
                if (pathname === "/") {
                    return { headers: { location: "https://www.example.test/" }, status: 301 };
                }

                return pathname === "/robots.txt" ? { body: "User-agent: *\nDisallow:\n" } : undefined;
            }

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/robots.txt") {
                return { body: "User-agent: *\nDisallow: /shop\n" };
            }

            return pathname === "/sitemap.xml"
                ? { body: `<urlset><url><loc>https://www.example.test/shop/a</loc></url><url><loc>https://www.example.test/blog/a</loc></url></urlset>` }
                : page(pathname);
        });
        const result = await scan(site, { budget: 10 });

        expect(site.calls).toContain("GET https://www.example.test/robots.txt");
        expect(site.calls.some((call) => call.includes("/shop/a"))).toBe(false);
        expect(roleUrls(result, "sample").map((path) => path.replace("https://www.example.test", ""))).toStrictEqual(["/blog/a"]);
    });

    const withRobots = (robots: { status: number } | undefined) => {
        const site = serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/robots.txt") {
                return robots === undefined ? { hang: true } : { status: robots.status };
            }

            if (pathname === "/sitemap.xml") {
                return { body: urlset("/a", "/b") };
            }

            return pathname === "/a" || pathname === "/b" ? page(pathname) : undefined;
        });

        return site;
    };

    it("treats a robots.txt that answers with a server error as closing the site: no sitemap, no sample", async () => {
        const site = withRobots({ status: 503 });
        const result = await scan(site, { budget: 10 });

        expect(site.calls.some((call) => call.includes("sitemap") || call.endsWith("/a") || call.endsWith("/b"))).toBe(false);
        expect(roleUrls(result, "sample")).toStrictEqual([]);
        expect(result.incomplete?.some((entry) => entry.role === "sitemap")).toBe(true);
        expect(roleUrls(result, "start")).toStrictEqual(["/"]);
    });

    it("treats a robots.txt that does not answer the same way", async () => {
        const site = withRobots(undefined);
        const result = await scan(site, { budget: 10 }, { deadlineMs: 400 });

        expect(site.calls.some((call) => call.includes("sitemap"))).toBe(false);
        expect(roleUrls(result, "sample")).toStrictEqual([]);
    });

    it("lets a robots.txt that answers 404 allow everything", async () => {
        const site = withRobots({ status: 404 });
        const result = await scan(site, { budget: 10 });

        expect(roleUrls(result, "sample").sort((a, b) => a.localeCompare(b))).toStrictEqual(["/a", "/b"]);
    });
});

describe("requests that must stay on the site", () => {
    it("does not follow a redirect of a sample page or of a sitemap file to another site, and does follow one to the www variant", async () => {
        const site = serve((request) => {
            const { hostname, pathname } = request.url;

            if (hostname === "other.test") {
                return page("Other");
            }

            if (hostname === "www.example.test") {
                return pathname === "/moved" ? page("Moved") : undefined;
            }

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/robots.txt") {
                return { body: `User-agent: *\nSitemap: ${BASE}/sitemap.xml\nSitemap: ${BASE}/elsewhere.xml\n` };
            }

            if (pathname === "/elsewhere.xml") {
                return { headers: { location: "https://other.test/stolen.xml" }, status: 301 };
            }

            if (pathname === "/leave") {
                return { headers: { location: "https://other.test/x" }, status: 302 };
            }

            if (pathname === "/move") {
                return { headers: { location: "https://www.example.test/moved" }, status: 301 };
            }

            return pathname === "/sitemap.xml" ? { body: urlset("/leave", "/move") } : undefined;
        });
        const result = await scan(site, { budget: 10 });

        expect(site.calls.some((call) => call.includes("other.test"))).toBe(false);
        expect(roleUrls(result, "sample")).toStrictEqual(["/move"]);
        expect(result.pages.find((entry) => entry.role === "sample" && entry.url.endsWith("/move"))?.finalUrl).toBe("https://www.example.test/moved");
        expect(result.incomplete?.some((entry) => entry.role === "sitemap" && entry.url.endsWith("/elsewhere.xml"))).toBe(true);
    });
});

describe("requests in flight to one site", () => {
    it("counts the host with and without www as one site", async () => {
        const urls = Array.from({ length: 12 }, (_value, number) => `${number % 2 === 0 ? "https://www.example.test" : BASE}/p${String(number)}`);
        let active = 0;
        let most = 0;
        const site = serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/") {
                return page("Start");
            }

            if (pathname === "/sitemap.xml") {
                return { body: `<urlset>${urls.map((url) => `<url><loc>${url}</loc></url>`).join("")}</urlset>` };
            }

            return pathname.startsWith("/p") ? { ...page(pathname), delayMs: 40 } : undefined;
        });
        const counted: Transport = async (request) => {
            active += request.url.pathname.startsWith("/p") ? 1 : 0;
            most = Math.max(most, active);

            try {
                return await site.transport(request);
            } finally {
                active -= request.url.pathname.startsWith("/p") ? 1 : 0;
            }
        };

        await scanSite(BASE, { concurrencyPerHost: 2, resolve: resolveAddress, transport: counted }, { ...FULL_SCAN, sample: { budget: 30 } });

        expect(most).toBeLessThanOrEqual(2);
        expect(most).toBeGreaterThan(0);
    });

    it("counts a redirect hop against the host it goes to, so a slow chain does not hold the first host's slots", async () => {
        let slowInFlight = 0;
        let seenAtFirstHost = 0;
        const site = serve((request) => {
            const { hostname, pathname } = request.url;

            if (hostname === "other.test") {
                return { ...page("Slow"), delayMs: 300 };
            }

            if (pathname === "/") {
                return page("Start");
            }

            return pathname.startsWith("/p") ? { headers: { location: `https://other.test${pathname}` }, status: 302 } : undefined;
        });
        const watching: Transport = async (request) => {
            if (request.url.hostname !== "other.test") {
                seenAtFirstHost = Math.max(seenAtFirstHost, slowInFlight);

                return site.transport(request);
            }

            slowInFlight += 1;

            try {
                return await site.transport(request);
            } finally {
                slowInFlight -= 1;
            }
        };

        await scanSite(BASE, { concurrencyPerHost: 1, resolve: resolveAddress, transport: watching }, { ...FULL_SCAN, pinned: ["/p1", "/p2", "/p3"] });

        // The first host's single slot is free again once a request has been answered with a redirect: the next pinned page is asked for while the first one waits on the other host.
        expect(seenAtFirstHost).toBeGreaterThan(0);
    });
});

describe("the pages every check reads and the budget", () => {
    const PAGES = Array.from({ length: 49 }, (_value, number) => `/s${String(number % 7)}/seite-${String(number)}`);
    const NAV = Array.from({ length: 8 }, (_value, number) => `/n/nav-${String(number)}`);
    /** A site whose start page links to eight navigation pages, with `pages` listed in its sitemap. */
    const navSite = (pages: string[]) =>
        serve((request) => {
            const { pathname } = request.url;

            if (pathname === "/") {
                return {
                    body: `<html><head><title>Start</title></head><body><header><nav>${NAV.map((link) => `<a href="${link}">${link}</a>`).join("")}</nav></header><main><h1>Start</h1></main></body></html>`,
                    headers: HTML,
                };
            }

            if (pathname === "/sitemap.xml") {
                return { body: urlset(...pages) };
            }

            return pages.includes(pathname) || NAV.includes(pathname) ? page(pathname) : undefined;
        });

    it("does not count the start page and the navigation against the budget", async () => {
        const result = await scan(navSite(PAGES), { budget: 5 });

        expect(roleUrls(result, "navigation")).toHaveLength(8);
        expect(roleUrls(result, "sample")).toHaveLength(5);
    });

    it("reads at most 150 pages in all: on the largest budget the pages every check reads come out of it", async () => {
        const many = Array.from({ length: 400 }, (_value, number) => `/s${String(number % 9)}/seite-${String(number)}`);
        const result = await scan(navSite(many), { budget: 150 });
        const read = result.pages.filter((entry) => ["legal", "navigation", "pinned", "sample", "start"].includes(entry.role ?? ""));

        expect(read).toHaveLength(150);
        expect(roleUrls(result, "sample")).toHaveLength(150 - 1 - 8);
    });

    it("covers a 50-page site in three checks of a budget of 20, each asked for the pages the ones before did not read", async () => {
        const known = new Set<string>();
        const everything = [...PAGES, ...NAV, "/"];

        for (let round = 0; round < 3; round += 1) {
            const unread = everything.filter((path) => !known.has(path)).map((path) => `${BASE}${path}`);
            const result = await scan(navSite(PAGES), { budget: 20, rotation: unread });

            for (const entry of result.pages.filter((one) => ["legal", "navigation", "pinned", "sample", "start"].includes(one.role ?? ""))) {
                known.add(new URL(entry.url).pathname);
            }
        }

        expect(everything.filter((path) => !known.has(path))).toStrictEqual([]);
    });
});

describe("the address a finding's page was listed under", () => {
    const finding = (page: string) => {
        return {
            basis: [],
            group: "seo",
            kind: "measured",
            needsLegalReview: false,
            page,
            ruleId: "seo-title-duplicate",
            severity: "low",
            state: "found",
            stepKey: "seo-metadata",
            values: {},
        } as unknown as Parameters<typeof summariseScan>[1][number];
    };

    it("is the sitemap's address when the page redirected within the site", async () => {
        const site = sitemapSite(({ url }) =>
            url.pathname === "/shop/artikel-0"
                ? { headers: { location: `${BASE}/shop/artikel-0-neu` }, status: 301 }
                : url.pathname === "/shop/artikel-0-neu"
                  ? page("neu")
                  : undefined,
        );
        const result = await scan(site, { budget: 40 });
        const read = result.pages.find((entry) => entry.role === "sample" && entry.url.endsWith("/shop/artikel-0"));

        expect(read?.finalUrl).toBe(`${BASE}/shop/artikel-0-neu`);

        const [found] = summariseScan(result, [finding(`${BASE}/shop/artikel-0-neu`)]).findings;

        expect(found).toMatchObject({ listedAs: `${BASE}/shop/artikel-0`, page: `${BASE}/shop/artikel-0-neu` });
    });

    it("is the page list's spelling when the sitemap says http and the site answers over https, or with another host form", () => {
        const scanned = {
            inventory: {
                attempted: [],
                read: ["http://www.example.test/p1/"],
                source: "sitemap",
                truncated: false,
                urls: [{ section: "/", url: "http://www.example.test/p1/" }],
            },
            origin: BASE,
            pages: [
                {
                    body: "",
                    finalUrl: "https://example.test/p1",
                    headers: { "content-type": "text/html" },
                    role: "sample",
                    status: 200,
                    url: "http://www.example.test/p1/",
                },
            ],
        } as unknown as Parameters<typeof summariseScan>[0];
        const [found] = summariseScan(scanned, [finding("https://example.test/p1")]).findings;

        expect(found?.listedAs).toBe("http://www.example.test/p1/");
    });

    it("is missing on a finding about the site as a whole", () => {
        const scanned = { origin: BASE, pages: [] } as unknown as Parameters<typeof summariseScan>[0];
        const sitewide = { ...finding(BASE), page: undefined } as Parameters<typeof summariseScan>[1][number];

        expect(summariseScan(scanned, [sitewide]).findings[0]).not.toHaveProperty("listedAs");
    });
});

describe("a legal page the owner named", () => {
    it("is read without a link and replaces the page by link, while another site's address is never asked", async () => {
        const privacy = { body: "<html><body><h1>Datenschutzerklärung</h1><p>personenbezogene Daten</p></body></html>", headers: HTML };
        const site = serve(({ url }) => {
            if (url.pathname === "/") {
                return { body: '<html><body><main><a href="/datenschutz-alt">Datenschutz</a></main></body></html>', headers: HTML };
            }

            if (url.pathname === "/datenschutz-alt") {
                return { body: "<html><body><h1>Datenschutz</h1><p>alt</p></body></html>", headers: HTML };
            }

            return url.pathname === "/rechtliches/datenschutz" ? privacy : undefined;
        });
        const result = await scanSite(
            BASE,
            { resolve: resolveAddress, transport: site.transport },
            { ...FULL_SCAN, legalPageUrls: { imprint: "https://other.test/impressum", privacy: "/rechtliches/datenschutz" } },
        );

        expect(roleUrls(result, "legal")).toStrictEqual(["/rechtliches/datenschutz"]);
        expect(result.legalPageOverrides).toStrictEqual({ privacy: `${BASE}/rechtliches/datenschutz` });
        expect(findLegalPages(result).find((page) => page.kind === "privacy")?.page?.finalUrl).toBe(`${BASE}/rechtliches/datenschutz`);
        expect(site.calls.some((call) => call.includes("other.test"))).toBe(false);
    });
});
