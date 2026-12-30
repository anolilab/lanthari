/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { findLegalPages, readOwnerLegalPages } from "@/lib/site-check/legal/pages";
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

    it("takes one page for the imprint and the privacy policy when the link names both", () => {
        const both = (link: string): (string | undefined)[][] =>
            findLegalPages(scan([pageAt("/", `<footer>${link}</footer>`)])).map(({ kind, url }) => [kind, url]);
        const expected = [
            ["imprint", "https://example.test/impressum"],
            ["privacy", "https://example.test/impressum"],
        ];

        expect(both('<a href="/impressum">Impressum &amp; Datenschutz</a>')).toStrictEqual(expected);
        expect(both('<a href="/impressum">Impressum</a><a href="/impressum#datenschutz">Datenschutz</a>')).toStrictEqual(expected);
        // A page of its own wins, whatever comes first.
        expect(both('<a href="/impressum">Impressum &amp; Datenschutz</a><a href="/datenschutz">Datenschutz</a>')[1]).toStrictEqual([
            "privacy",
            "https://example.test/datenschutz",
        ]);
    });

    it("finds an imprint behind a button, on a one-page site, and a policy inside the imprint", () => {
        const imprint = "<p>Musterweg 1, 80331 Musterstadt, E-Mail info@example.test</p>";
        const kinds = (pages: ReturnType<typeof pageAt>[]) =>
            findLegalPages(scan(pages)).map(({ isButton, isUnlinked, kind, url }) => ({ isButton, isUnlinked, kind, url }));

        expect(kinds([pageAt("/", `<button onclick="location.href='/impressum.html'">Impressum</button>`)])).toStrictEqual([
            { isButton: true, isUnlinked: undefined, kind: "imprint", url: "https://example.test/impressum.html" },
        ]);
        expect(kinds([pageAt("/", `<h2>Impressum</h2>${imprint}`)])).toStrictEqual([
            { isButton: undefined, isUnlinked: true, kind: "imprint", url: "https://example.test/" },
        ]);
        expect(
            kinds([
                pageAt("/", '<a href="/impressum">Impressum</a>'),
                pageAt("/impressum", `<h1>Impressum</h1>${imprint}<h2>Datenschutzerklärung</h2><p>Wir verarbeiten personenbezogene Daten.</p>`, {
                    role: "legal",
                }),
            ]),
        ).toStrictEqual([
            { isButton: undefined, isUnlinked: undefined, kind: "imprint", url: "https://example.test/impressum" },
            { isButton: undefined, isUnlinked: true, kind: "privacy", url: "https://example.test/impressum" },
        ]);
        // The word in a link and an address in the footer do not make a page the imprint.
        expect(kinds([pageAt("/", `<a href="#">Impressum</a>${imprint}`)])).toStrictEqual([]);
    });

    it("does not take a skip link on the imprint for the link to it, and reads a link that names two pages", () => {
        const skip = pageAt("/impressum", '<nav><a href="#content">Zum Inhalt springen</a></nav><p>x</p>', { role: "legal" });

        expect(findLegalPages(scan([pageAt("/", '<main><a href="/impressum">Impressum</a></main>'), skip]))[0]?.text).toBe("Impressum");
        expect(
            findLegalPages(scan([pageAt("/", '<footer><a href="/rechtliches">Impressum | Widerrufsrecht</a></footer>')])).map((page) => page.kind),
        ).toStrictEqual(["imprint", "withdrawal"]);
    });

    it("prefers the page with the plain name to one that is about the subject, and takes a bare # for no page", () => {
        const pages = findLegalPages(
            scan([
                pageAt(
                    "/",
                    `<footer><a href="/impressum-generator/">Impressum-Muster</a><a href="/datenschutz-bewerbungen">Datenschutz Bewerbungen</a>
                    <a href="/impressum/">Impressum</a><a href="/datenschutz">Datenschutz</a></footer>`,
                ),
            ]),
        );

        expect(pages.map((page) => page.url)).toStrictEqual(["https://example.test/impressum/", "https://example.test/datenschutz"]);
        expect(findLegalPages(scan([pageAt("/", '<footer><a href="#">Datenschutzeinstellungen</a></footer>')]))).toStrictEqual([]);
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

    it("uses the page the owner named for a kind in place of the link's page, and when no link leads to it", () => {
        const start = pageAt("/", '<footer><a href="/datenschutz-alt">Datenschutz</a></footer>');
        const old = pageAt("/datenschutz-alt", "<h1>Datenschutz</h1><p>alt</p>", { role: "legal" });
        const named = pageAt("/rechtliches/datenschutz", "<h1>Datenschutzerklärung</h1><p>personenbezogene Daten</p>", { role: "legal" });
        const overridden = findLegalPages(scan([start, old, named], { legalPageOverrides: { privacy: "https://example.test/rechtliches/datenschutz" } }));

        expect(overridden.find((page) => page.kind === "privacy")).toMatchObject({ page: named, url: "https://example.test/rechtliches/datenschutz" });

        const unlinked = findLegalPages(scan([pageAt("/", "<main>x</main>"), named], { legalPageOverrides: { privacy: named.finalUrl } }));

        expect(unlinked).toHaveLength(1);
        expect(unlinked[0]).toMatchObject({ isUnlinked: true, kind: "privacy", page: named, url: named.finalUrl });
    });

    it("reports an owner-named page that was not read with the reason, not the link's page", () => {
        const start = pageAt("/", '<footer><a href="/datenschutz-alt">Datenschutz</a></footer>');
        const old = pageAt("/datenschutz-alt", "<h1>Datenschutz</h1><p>alt</p>", { role: "legal" });
        const [privacy] = findLegalPages(
            scan([start, old], {
                incomplete: [{ reason: "page-not-read", role: "legal", url: "https://example.test/rechtliches/datenschutz" }],
                legalPageOverrides: { privacy: "https://example.test/rechtliches/datenschutz" },
            }),
        );

        expect(privacy).toMatchObject({ failure: "page-not-read", kind: "privacy", page: undefined, url: "https://example.test/rechtliches/datenschutz" });
    });

    it("notes an owner-named page only when it was read with a 200", () => {
        const named = "https://example.test/rechtliches/datenschutz";
        const read = pageAt("/rechtliches/datenschutz", "<h1>Datenschutz</h1><p>personenbezogene Daten</p>", { role: "legal" });
        const missing = pageAt("/rechtliches/datenschutz", "", { role: "legal", status: 404 });

        expect(readOwnerLegalPages(scan([pageAt("/", "<main>x</main>"), read], { legalPageOverrides: { privacy: named } }))).toStrictEqual({ privacy: named });
        expect(readOwnerLegalPages(scan([pageAt("/", "<main>x</main>"), missing], { legalPageOverrides: { privacy: named } }))).toBeUndefined();
        expect(readOwnerLegalPages(scan([pageAt("/", "<main>x</main>")]))).toBeUndefined();
    });
});
