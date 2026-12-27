import { describe, expect, it } from "vitest";

import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { html } from "@/lib/site-check/rules/shop/fixtures";
import loadShopPages from "@/lib/site-check/shop/fetch-pages";
import { MAX_EXTRA_PAGES } from "@/lib/site-check/shop/targets";
import { resolve, transportFor } from "@/lib/site-check/shop/transport-fixture";

/** No test here touches the network: a fake transport answers and a table stands in for DNS. */

const start = pageAt(
    "/",
    html(
        "Shop",
        '<main><a href="/produkt/a">A</a><a href="/produkt/b?add-to-cart=1">B</a></main><footer><a href="/widerruf">Widerrufsbelehrung</a><a href="/versand">Versand</a></footer>',
    ),
);

describe("loadShopPages", () => {
    it("reads the linked legal pages and a product page, with GET only, and adds them as navigation pages", async () => {
        const { calls, transport } = transportFor({
            "https://example.test/produkt/a": { body: "<h1>A</h1>" },
            "https://example.test/versand": { body: "<h1>Versand</h1>" },
            "https://example.test/widerruf": { body: "<h1>Widerruf</h1>" },
        });
        const loaded = await loadShopPages(scan([start]), { resolve, transport });

        expect(new Set(calls)).toStrictEqual(
            new Set(["GET https://example.test/produkt/a", "GET https://example.test/versand", "GET https://example.test/widerruf"]),
        );
        expect(loaded.pages.map((page) => [page.finalUrl, page.role, page.status])).toStrictEqual([
            ["https://example.test/", "start", 200],
            ["https://example.test/widerruf", "navigation", 200],
            ["https://example.test/versand", "navigation", 200],
            ["https://example.test/produkt/a", "navigation", 200],
        ]);
    });

    it("asks for no page the test of the site's robots.txt closes, and records each as not read, when the check follows the file", async () => {
        const { calls, transport } = transportFor({
            "https://example.test/produkt/a": { body: "<h1>A</h1>" },
            "https://example.test/versand": { body: "<h1>Versand</h1>" },
            "https://example.test/widerruf": { body: "<h1>Widerruf</h1>" },
        });
        const loaded = await loadShopPages(scan([start]), { resolve, transport }, (path) => !path.startsWith("/widerruf") && !path.startsWith("/produkt"));

        expect(calls).toStrictEqual(["GET https://example.test/versand"]);
        expect(loaded.incomplete?.map((entry) => [entry.url, entry.reason])).toStrictEqual([
            ["https://example.test/widerruf", "page-not-read"],
            ["https://example.test/produkt/a", "page-not-read"],
        ]);
    });

    it("keeps the pages that answered with an error status as they are, so a missing page is not read as a clean one", async () => {
        const loaded = await loadShopPages(scan([start]), { resolve, transport: transportFor({}).transport });

        expect(loaded.pages.filter((page) => page.role === "navigation").every((page) => page.status === 404)).toBe(true);
    });

    it("records a request that did not finish and never reaches a host that is not public", async () => {
        const { calls, transport } = transportFor({});
        const loaded = await loadShopPages(scan([start]), { resolve: async () => [{ address: "10.0.0.5", family: 4 }], transport });

        expect(calls).toStrictEqual([]);
        expect(loaded.incomplete?.map((entry) => entry.reason)).toStrictEqual(["blocked", "blocked", "blocked"]);
        expect(loaded.pages).toHaveLength(1);
    });

    it("returns the scan as it is when there is nothing to read, without creating a fetcher", async () => {
        const original = scan([pageAt("/", html("Shop", "<p>x</p>"))]);
        const { calls, transport } = transportFor({});

        await expect(loadShopPages(original, { resolve, transport })).resolves.toBe(original);
        expect(calls).toStrictEqual([]);
    });

    it("reads at most the capped number of pages", async () => {
        const many = pageAt(
            "/",
            html(
                "Shop",
                `<main>${Array.from({ length: 30 }, (_value, index) => `<a href="/produkt/p${String(index)}">p</a>`).join("")}</main><footer><a href="/widerruf">Widerruf</a><a href="/agb">AGB</a><a href="/versand">Versand</a></footer>`,
            ),
        );
        const { calls, transport } = transportFor({});

        await loadShopPages(scan([many]), { resolve, transport });

        expect(calls.length).toBeLessThanOrEqual(MAX_EXTRA_PAGES);
        expect(calls.length).toBeGreaterThan(0);
    });
});
