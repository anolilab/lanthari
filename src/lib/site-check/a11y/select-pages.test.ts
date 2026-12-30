import { describe, expect, it } from "vitest";

import { MAX_PAGES, selectPages } from "@/lib/site-check/a11y/select-pages";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const FOOTER =
    '<footer><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a><a href="/agb">AGB</a><a href="/barrierefreiheit">Barrierefreiheit</a><a href="/kontakt">Kontakt</a></footer>';
const START = `<header><nav><a href="/leistungen">Leistungen</a></nav></header><main><h1>Start</h1><a href="/files/info.pdf">Infoblatt</a></main>${FOOTER}`;

describe("selectPages", () => {
    it("picks the start page, the legal pages, the contact page, a page with another layout and one linked PDF, in that order", () => {
        const selected = selectPages(scan([pageAt("/", START), pageAt("/leistungen", "<main><form><input></form><table></table></main>")]));

        expect(selected).toStrictEqual([
            { role: "start", url: "https://example.test/" },
            { role: "legal", url: "https://example.test/impressum" },
            { role: "legal", url: "https://example.test/datenschutz" },
            { role: "legal", url: "https://example.test/agb" },
            { role: "accessibility-information", url: "https://example.test/barrierefreiheit" },
            { role: "contact", url: "https://example.test/kontakt" },
            { role: "layout", url: "https://example.test/leistungen" },
            { role: "document", url: "https://example.test/files/info.pdf" },
        ]);
    });

    it("takes the differently laid out page from the pages of the site's sections before the navigation pages, the largest section first", () => {
        const withNavigation = pageAt("/leistungen", "<main><form></form></main>");
        const first = pageAt("/blog/a1", "<main><table></table></main>", { role: "sample" });
        const second = pageAt("/shop/b1", "<main><video></video></main>", { role: "sample" });
        const selected = selectPages(scan([pageAt("/", START), withNavigation, first, second]));

        expect(selected.find((entry) => entry.role === "layout")).toStrictEqual({ role: "layout", url: "https://example.test/blog/a1" });
    });

    it("is the same list for the same scan", () => {
        const pages = scan([pageAt("/", START), pageAt("/leistungen", "<main><form></form></main>")]);

        expect(selectPages(pages)).toStrictEqual(selectPages(pages));
    });

    it("takes a page with the same layout as the start page for nothing, and has no layout page without a second page", () => {
        const same = '<header></header><nav></nav><main><a href="/a">A</a></main><footer></footer>';

        expect(selectPages(scan([pageAt("/", same), pageAt("/a", same)])).map((entry) => entry.role)).toStrictEqual(["start"]);
        expect(selectPages(scan([pageAt("/", same)])).map((entry) => entry.role)).toStrictEqual(["start"]);
    });

    it("leaves out links to other sites, to mail and addresses it already has, and a link without an http address", () => {
        const html =
            '<footer><a href="https://other.test/impressum">Impressum</a><a href="mailto:a@example.test">Kontakt</a><a href="/kontakt#form">Kontakt</a><a href="/kontakt">Kontakt</a></footer><a href="https://other.test/a.pdf">PDF</a>';
        const selected = selectPages(scan([pageAt("/", html)]));

        expect(selected).toStrictEqual([
            { role: "start", url: "https://example.test/" },
            { role: "contact", url: "https://example.test/kontakt" },
        ]);
    });

    it("prefers a footer link for the contact page", () => {
        const html = '<main><a href="/kontakt-aufnehmen">Kontakt aufnehmen</a></main><footer><a href="/kontakt">Kontakt</a></footer>';

        expect(selectPages(scan([pageAt("/", html)])).at(1)).toStrictEqual({ role: "contact", url: "https://example.test/kontakt" });
    });

    it("never goes over the cap", () => {
        expect(MAX_PAGES).toBe(10);
        expect(selectPages(scan([pageAt("/", START)]), 3)).toHaveLength(3);
    });

    it("selects nothing for a scan without a start page", () => {
        expect(selectPages({ origin: "https://example.test", pages: [] })).toStrictEqual([]);
    });
});
