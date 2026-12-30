import { describe, expect, it } from "vitest";

import informationPageFacts from "@/lib/site-check/a11y/information-page";
import { selectPages } from "@/lib/site-check/a11y/select-pages";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const FOOTER = '<footer><a href="/barrierefreiheit">Barrierefreiheit</a><a href="/agb">AGB</a></footer>';
const INFORMATION = "<main><h1>Barrierefreiheit</h1><p>Zuständige Marktüberwachungsbehörde ist die Beispielbehörde.</p></main>";

const facts = (pages: ReturnType<typeof pageAt>[]) => {
    const http = scan(pages);

    return informationPageFacts(http, selectPages(http));
};

describe("informationPageFacts", () => {
    it("finds a page of its own that names an authority and that every read page links to", () => {
        const result = facts([
            pageAt("/", `<main>x</main>${FOOTER}`),
            pageAt("/barrierefreiheit", `${INFORMATION}${FOOTER}`),
            pageAt("/agb", `<main>AGB</main>${FOOTER}`),
        ]);

        expect(result).toStrictEqual({
            authorityNamed: true,
            kind: "own-page",
            linkable: 2,
            linkedFrom: 2,
            parts: { barriers: false, enforcement: true, feedback: false, requirements: false },
            partsGap: "not-a-statement",
            truncated: false,
            url: "https://example.test/barrierefreiheit",
        });
    });

    it("sees a page that no other page links to", () => {
        const result = facts([pageAt("/", `<main>x</main>${FOOTER}`), pageAt("/barrierefreiheit", INFORMATION), pageAt("/agb", "<main>AGB</main>")]);

        expect(result).toMatchObject({ kind: "own-page", linkable: 2, linkedFrom: 1 });
    });

    it("reports a page without any authority word as naming none", () => {
        const result = facts([pageAt("/", FOOTER), pageAt("/barrierefreiheit", "<main><h1>Barrierefreiheit</h1><p>Wir bemühen uns.</p></main>")]);

        expect(result).toMatchObject({ authorityNamed: false, kind: "own-page" });
    });

    it("counts an authority named in the terms for a page that has none of its own", () => {
        const result = facts([
            pageAt("/", FOOTER),
            pageAt("/barrierefreiheit", "<main><h1>Barrierefreiheit</h1></main>"),
            pageAt("/agb", "<main><h2>Barrierefreiheit</h2><p>Die Marktüberwachungsbehörde ist das Beispielamt.</p></main>"),
        ]);

        expect(result).toMatchObject({ authorityNamed: true, kind: "own-page" });
    });

    it("finds a section of the terms when there is no page of its own", () => {
        const result = facts([
            pageAt("/", '<footer><a href="/agb">AGB</a></footer>'),
            pageAt("/agb", "<main><h2>Barrierefreiheit</h2><p>Die Marktüberwachungsbehörde ist das Beispielamt.</p></main>"),
        ]);

        expect(result).toMatchObject({ authorityNamed: true, kind: "terms-section", url: "https://example.test/agb" });
    });

    it("has nothing to say when neither exists, and cannot read a page that was not fetched", () => {
        expect(facts([pageAt("/", "<main>x</main>")])).toMatchObject({ authorityNamed: undefined, kind: "none", url: undefined });
        expect(facts([pageAt("/", FOOTER)])).toMatchObject({ authorityNamed: undefined, kind: "own-page", linkable: 1, linkedFrom: 1 });
    });

    it("does not count a page that was cut at the size limit or is not HTML as one that fails to link", () => {
        const cut = pageAt("/cut", "<main>no footer left</main>", { truncated: true });
        const data = pageAt("/data.json", "{}", { headers: { "content-type": "application/json" } });
        const http = scan([pageAt("/", FOOTER), pageAt("/barrierefreiheit", INFORMATION), cut, data]);
        const selected = [...selectPages(http), { role: "legal" as const, url: cut.finalUrl }, { role: "legal" as const, url: data.finalUrl }];

        expect(informationPageFacts(http, selected)).toMatchObject({ linkable: 1, linkedFrom: 1 });
    });

    it("marks a page that was cut at the size limit", () => {
        const result = facts([pageAt("/", FOOTER), pageAt("/barrierefreiheit", "<main>Barrierefreiheit</main>", { truncated: true })]);

        expect(result).toMatchObject({ authorityNamed: false, truncated: true });
    });

    it("does not take a terms page that a check following robots.txt did not read for a terms page without the section: the information is not found by text search there", () => {
        const http = scan([pageAt("/", '<footer><a href="/agb">AGB</a></footer>')]);
        const closed = { ...http, incomplete: [{ reason: "page-not-read" as const, role: "legal" as const, url: "https://example.test/agb" }] };

        expect(informationPageFacts(http, selectPages(http))).toMatchObject({ kind: "none" });
        expect(informationPageFacts(closed, selectPages(closed))).toMatchObject({
            authorityNamed: undefined,
            kind: "terms-section",
            url: "https://example.test/agb",
        });
    });
});
