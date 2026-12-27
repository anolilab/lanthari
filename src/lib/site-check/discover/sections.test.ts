import { describe, expect, it } from "vitest";

import { foldCrowdedSections, ROOT_SECTION, sectionOf } from "@/lib/site-check/discover/sections";

describe("sectionOf", () => {
    it("puts a page directly below the root in the root section", () => {
        expect(sectionOf("https://example.test/")).toBe(ROOT_SECTION);
        expect(sectionOf("https://example.test/impressum")).toBe(ROOT_SECTION);
        expect(sectionOf("https://example.test/mein-sehr-langer-seitentitel-ohne-ende")).toBe(ROOT_SECTION);
    });

    it("groups by the first path segment and folds ids and slugs after it", () => {
        expect(sectionOf("https://example.test/blog/123-titel")).toBe("/blog/:id");
        expect(sectionOf("https://example.test/blog/456-anders")).toBe("/blog/:id");
        expect(sectionOf("https://example.test/produkte/rotes-sofa-aus-leder")).toBe("/produkte/:slug");
        expect(sectionOf("https://example.test/produkte/7")).toBe("/produkte/:id");
        expect(sectionOf("https://example.test/orders/3f2504e0-4f89-11d3-9a0c-0305e82c3301")).toBe("/orders/:id");
        expect(sectionOf("https://example.test/shop/artikel-7")).toBe("/shop/:id");
    });

    it("keeps short names, and the first two segments of a deeper path", () => {
        expect(sectionOf("https://example.test/leistungen/web-design")).toBe("/leistungen/web-design");
        expect(sectionOf("https://example.test/shop/schuhe/air-max-90-rot")).toBe("/shop/schuhe");
        expect(sectionOf("https://example.test/Blog/Kategorie/x")).toBe("/blog/kategorie");
    });

    it("ignores the query and the fragment, and gives the root section to what is not a URL", () => {
        expect(sectionOf("https://example.test/blog/a-b-c?page=2#x")).toBe("/blog/:slug");
        expect(sectionOf("nonsense")).toBe(ROOT_SECTION);
    });
});

describe("foldCrowdedSections", () => {
    const sections = (first: string, count: number): string[] => Array.from({ length: count }, (_value, number) => `/${first}/name${String(number)}`);

    it("folds the sections of a first segment that has more than five into one", () => {
        const fold = foldCrowdedSections([...sections("cities", 6), ...sections("docs", 3), "/"]);

        expect(fold("/cities/name4")).toBe("/cities/:slug");
        expect(fold("/cities/:id")).toBe("/cities/:slug");
        expect(fold("/docs/name1")).toBe("/docs/name1");
        expect(fold("/")).toBe("/");
    });

    it("leaves five alone", () => {
        expect(foldCrowdedSections(sections("cities", 5))("/cities/name3")).toBe("/cities/name3");
    });
});
