import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";

/** Synthetic scans for the rule tests. Every host is `example.test`; no real site's content is used. */

const ORIGIN = "https://example.test";

const HTML_HEADERS = { "content-type": "text/html; charset=utf-8" };

const page = (body: string, overrides: Partial<PageResponse> = {}): PageResponse => {
    return { body, finalUrl: `${ORIGIN}/`, headers: { ...HTML_HEADERS }, status: 200, url: `${ORIGIN}/`, ...overrides };
};

/** A page at a path, as the start page unless a role is given. */
const pageAt = (path: string, body: string, overrides: Partial<PageResponse> = {}): PageResponse =>
    page(body, { finalUrl: `${ORIGIN}${path}`, role: path === "/" ? "start" : "navigation", url: `${ORIGIN}${path}`, ...overrides });

const scan = (pages: PageResponse[], overrides: Partial<HttpScan> = {}): HttpScan => {
    return { origin: ORIGIN, pages, ...overrides };
};

/** A head with everything the page rules look for, so a test breaks one thing at a time. */
const HEAD = [
    "<title>Leistungen</title>",
    '<meta name="description" content="Eine kurze Beschreibung der Seite.">',
    '<link rel="canonical" href="https://example.test/">',
    '<meta property="og:title" content="Leistungen">',
    '<meta property="og:image" content="https://example.test/bild.png">',
].join("");

/** A complete page: language, head, one h1. */
const goodHtml = (extraHead = "", body = "<h1>Willkommen</h1>"): string =>
    `<!doctype html><html lang="de"><head>${HEAD}${extraHead}</head><body>${body}</body></html>`;

/** A sitemap URL that was checked by status only. */
const statusPage = (path: string, status: number, headers: Record<string, string> = {}): PageResponse =>
    page("", { finalUrl: `${ORIGIN}${path}`, headers, role: "sitemap-url", status, url: `${ORIGIN}${path}` });

export { goodHtml, HEAD, HTML_HEADERS, ORIGIN, page, pageAt, scan, statusPage };
