/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { findLegalPages } from "@/lib/site-check/legal/pages";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const FOOTER =
    '<footer><a href="/impressum/">Impressum</a><a href="/datenschutz">Datenschutzerklärung</a><a href="/agb">AGB</a><a href="/widerruf">Widerrufsbelehrung</a></footer>';

describe("finding the legal pages", () => {
    it("finds the imprint, privacy, terms and withdrawal pages from the footer, in a fixed order", () => {
        const pages = findLegalPages(scan([pageAt("/", `<main>x</main>${FOOTER}`)]));

        expect(pages.map(({ kind, url }) => [kind, url])).toStrictEqual([
            ["imprint", "https://example.test/impressum/"],
            ["privacy", "https://example.test/datenschutz"],
            ["terms", "https://example.test/agb"],
            ["withdrawal", "https://example.test/widerruf"],
        ]);
    });

    it("finds a page by a word in its address when the link text says nothing", () => {
        const pages = findLegalPages(scan([pageAt("/", '<footer><a href="/legal/impressum"><img src="/i.svg"></a></footer>')]));

        expect(pages.map((page) => page.kind)).toStrictEqual(["imprint"]);
    });

    it("prefers a footer link to a link in the body", () => {
        const pages = findLegalPages(
            scan([
                pageAt("/", '<main><a href="/blog/datenschutz-tipps">Datenschutz im Alltag</a></main><footer><a href="/datenschutz">Datenschutz</a></footer>'),
            ]),
        );

        expect(pages.map((page) => page.url)).toStrictEqual(["https://example.test/datenschutz"]);
    });

    it("attaches the fetched page when the scan read it", () => {
        const imprint = pageAt("/impressum", "<h1>Impressum</h1>");
        const [found] = findLegalPages(scan([pageAt("/", FOOTER), imprint]));

        expect(found?.page).toBe(imprint);
    });

    it("leaves out links to other sites, to mail and to pages that say nothing", () => {
        const pages = findLegalPages(
            scan([
                pageAt(
                    "/",
                    '<footer><a href="https://other.test/impressum">Impressum</a><a href="mailto:a@example.test">Datenschutz</a><a href="/kontakt">Kontakt</a></footer>',
                ),
            ]),
        );

        expect(pages).toStrictEqual([]);
    });

    it("keeps a response that is not a 200 and a request that did not finish apart from a page that was read", () => {
        const gone = pageAt("/impressum", "", { status: 404 });
        const [imprint, privacy] = findLegalPages(
            scan([pageAt("/", FOOTER), gone], { incomplete: [{ reason: "timeout", role: "legal", url: "https://example.test/datenschutz" }] }),
        );

        expect(imprint).toMatchObject({ kind: "imprint", page: undefined, response: gone });
        expect(privacy).toMatchObject({ failure: "timeout", kind: "privacy", page: undefined, response: undefined });
    });

    it("finds a page by the address that was requested when the link redirected elsewhere", () => {
        const moved = pageAt("/impressum", "<h1>Impressum</h1>", { finalUrl: "https://example.test/legal/impressum", role: "legal" });
        const [found] = findLegalPages(scan([pageAt("/", FOOTER), moved]));

        expect(found?.page).toBe(moved);
    });

    it("does not take the empty answer of a status-only request for a page that was read", () => {
        const checked = pageAt("/impressum", "", { role: "sitemap-url" });
        const [found] = findLegalPages(scan([pageAt("/", FOOTER), checked]));

        expect(found).toMatchObject({ page: undefined, response: undefined });
    });

    it("lets the start page win when a link of the same rank is on two pages", () => {
        const other = pageAt("/a", '<footer><a href="/privacy-old">Datenschutz</a></footer>');
        const start = pageAt("/", '<footer><a href="/datenschutz">Datenschutz</a></footer>');
        const first = findLegalPages(scan([other, start]));
        const second = findLegalPages(scan([start, other]));

        expect(first.map((page) => page.url)).toStrictEqual(["https://example.test/datenschutz"]);
        expect(second).toStrictEqual(first);
    });

    it("ranks a link about consent settings after a plain link in the same place, and only there", () => {
        const settings = '<a href="/cookie-einstellungen">Datenschutzeinstellungen</a>';
        const plain = '<a href="/datenschutz">Datenschutzerklärung</a>';

        expect(findLegalPages(scan([pageAt("/", `<footer>${settings}${plain}</footer>`)])).map((page) => page.url)).toStrictEqual([
            "https://example.test/datenschutz",
        ]);
        expect(findLegalPages(scan([pageAt("/", `<footer>${settings}</footer>`)])).map((page) => page.kind)).toStrictEqual(["privacy"]);
        // Where the link sits counts first: a settings link in the footer still beats a link in the body.
        expect(findLegalPages(scan([pageAt("/", `<main>${plain}</main><footer>${settings}</footer>`)])).map((page) => page.url)).toStrictEqual([
            "https://example.test/cookie-einstellungen",
        ]);
    });

    it("does not treat a footer link that names cookies and privacy together as weak", () => {
        const pages = findLegalPages(
            scan([
                pageAt(
                    "/",
                    '<main><a href="/blog/datenschutz-tipps">Datenschutz im Alltag</a></main><footer><a href="/datenschutz">Datenschutz &amp; Cookies</a></footer>',
                ),
            ]),
        );

        expect(pages.map((page) => page.url)).toStrictEqual(["https://example.test/datenschutz"]);
    });

    it("finds English pages too", () => {
        const pages = findLegalPages(
            scan([
                pageAt("/", '<footer><a href="/legal-notice">Legal notice</a><a href="/privacy">Privacy policy</a><a href="/shipping">Shipping</a></footer>'),
            ]),
        );

        expect(pages.map((page) => page.kind)).toStrictEqual(["imprint", "privacy", "shipping"]);
    });
});
