/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { PAGE_FACTS_VERSION, pageFactsOf } from "@/lib/site-check/discover/page-facts";
import type { Inventory } from "@/lib/site-check/http-types";
import { goodHtml, HTML_HEADERS, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const INVENTORY: Inventory = { attempted: [], read: [], source: "sitemap", truncated: false, urls: [] };
const FOOTER = '<footer><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a></footer>';
const withInventory = (...pages: ReturnType<typeof pageAt>[]) => scan(pages, { inventory: INVENTORY });
const factOf = (facts: ReturnType<typeof pageFactsOf>, path: string) => facts?.pages.find((entry) => entry.url === `${ORIGIN}${path}`);

describe("pageFactsOf", () => {
    it("makes none for a scan without a page list (the one-time free check)", () => {
        expect(pageFactsOf(scan([pageAt("/", goodHtml())]))).toBeUndefined();
    });

    it("reads the title, the canonical address, the robots directives and the vendors of a page it could judge", () => {
        const html = goodHtml(
            '<meta name="robots" content="NoIndex, follow"><script src="https://www.googletagmanager.com/gtm.js?id=GTM-X"></script><img src="https://www.facebook.com/tr?id=1"><script src="/own.js"></script>',
        );
        const facts = pageFactsOf(withInventory(pageAt("/", html, { headers: { ...HTML_HEADERS, "x-robots-tag": "noarchive" } })));

        expect(facts?.version).toBe(PAGE_FACTS_VERSION);
        expect(factOf(facts, "/")).toStrictEqual({
            canonical: "https://example.test/",
            robots: "follow,noarchive,noindex",
            status: 200,
            title: "Leistungen",
            url: `${ORIGIN}/`,
            vendors: ["Google Tag Manager"],
        });
    });

    it("resolves a relative canonical against the page and drops its fragment", () => {
        const html = '<html><head><title>T</title><link rel="canonical" href="/seite#top"></head><body>x</body></html>';

        expect(factOf(pageFactsOf(withInventory(pageAt("/a", html))), "/a")?.canonical).toBe("https://example.test/seite");
    });

    it("gives a page that answered something else than 200 its status alone", () => {
        const facts = pageFactsOf(withInventory(pageAt("/", goodHtml()), pageAt("/gone", "<html><title>Weg</title></html>", { status: 404 })));

        expect(factOf(facts, "/gone")).toStrictEqual({ status: 404, url: `${ORIGIN}/gone` });
    });

    it("gives a page whose body was cut its status alone, so a cut page never reads as a removed title", () => {
        const cut = pageAt("/long", "<html><head><title>Lang</title>", { truncated: true });

        expect(factOf(pageFactsOf(withInventory(pageAt("/", goodHtml()), cut)), "/long")).toStrictEqual({ status: 200, url: `${ORIGIN}/long` });
    });

    it("gives a page whose markup ends inside a tag its status alone", () => {
        const broken = pageAt("/broken", '<html><head><title>Kaputt</title></head><body><a href="/x');

        expect(factOf(pageFactsOf(withInventory(pageAt("/", goodHtml()), broken)), "/broken")).toStrictEqual({ status: 200, url: `${ORIGIN}/broken` });
    });

    it("leaves a bot-challenge page that answered 200 out, so it never reads as a page whose title is gone", () => {
        const challenge = pageAt("/c", "<html><head><title>Just a moment...</title></head><body>wait</body></html>", { status: 200 });

        expect(factOf(pageFactsOf(withInventory(pageAt("/", goodHtml()), challenge)), "/c")).toBeUndefined();
    });

    it("leaves a page the checker was held back from out altogether, whatever its status, so bot protection turned on is no change of the pages", () => {
        const blocked = pageAt("/b", "<html><head><title>Forbidden</title></head><body>no</body></html>", {
            headers: { ...HTML_HEADERS, "cf-mitigated": "challenge" },
            status: 403,
        });
        const waiting = pageAt("/w", "<html><head><title>Just a moment...</title></head><body>wait</body></html>", { status: 503 });
        const limited = pageAt("/l", "<html><head><title>Zu viele Anfragen</title></head><body>langsam</body></html>", { status: 429 });
        const facts = pageFactsOf(withInventory(pageAt("/", goodHtml()), blocked, waiting, limited));

        expect(facts?.pages.map((entry) => entry.url)).toStrictEqual([`${ORIGIN}/`]);
    });

    it("keeps the status of a page that answers an error of its own", () => {
        const forbidden = pageAt("/admin", "<html><head><title>Kein Zutritt</title></head><body>nein</body></html>", { status: 403 });

        expect(factOf(pageFactsOf(withInventory(pageAt("/", goodHtml()), forbidden)), "/admin")).toStrictEqual({ status: 403, url: `${ORIGIN}/admin` });
    });

    it("lists a page asked for twice once, and leaves out the probes and status checks that were not read as pages", () => {
        const probe = page("", { finalUrl: `${ORIGIN}/x`, role: "sitemap-url", url: `${ORIGIN}/x` });
        const facts = pageFactsOf(withInventory(pageAt("/", goodHtml()), pageAt("/", goodHtml(), { role: "navigation" }), probe));

        expect(facts?.pages.map((entry) => entry.url)).toStrictEqual([`${ORIGIN}/`]);
    });

    it("measures no vendor from a host that only looks like one", () => {
        const html = goodHtml('<script src="https://www.googletagmanager.com.evil.test/x.js"></script>');

        expect(factOf(pageFactsOf(withInventory(pageAt("/", html))), "/")?.vendors).toStrictEqual([]);
    });
});

describe("pageFactsOf, the legal texts", () => {
    const start = pageAt("/", `<main>x</main>${FOOTER}`);

    it("reads the privacy policy and the imprint as normalised lines, without the page's menu and footer", () => {
        const facts = pageFactsOf(
            withInventory(
                start,
                pageAt(
                    "/datenschutz",
                    "<header>Kopf</header><main><h1>Datenschutz</h1><p>Wir speichern  nichts.</p><p>Wir speichern nichts.</p></main><footer>© 2026</footer>",
                ),
                pageAt("/impressum", "<main><h1>Impressum</h1><p>Muster GmbH</p></main>"),
            ),
        );

        expect(facts?.texts).toStrictEqual([
            { kind: "imprint", lines: ["Impressum", "Muster GmbH"], truncated: false, url: `${ORIGIN}/impressum` },
            { kind: "privacy", lines: ["Datenschutz", "Wir speichern nichts."], truncated: false, url: `${ORIGIN}/datenschutz` },
        ]);
    });

    it("sends no text for a legal page that was not read, answered 404 or was cut", () => {
        const gone = pageAt("/datenschutz", "<main><p>Weg</p></main>", { status: 404 });
        const cut = pageAt("/impressum", "<main><p>Teil</p>", { truncated: true });

        expect(pageFactsOf(withInventory(start, gone, cut))?.texts).toStrictEqual([]);
        expect(pageFactsOf(withInventory(start))?.texts).toStrictEqual([]);
    });

    it("sends no text for a legal page that shows none", () => {
        expect(pageFactsOf(withInventory(start, pageAt("/datenschutz", "<nav>nur Menü</nav>")))?.texts).toStrictEqual([]);
    });
});
