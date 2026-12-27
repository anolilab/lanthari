import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SITE_URL } from "~/brand";
import { parseContentPath } from "~/lib/content-path";
import type { ComparisonSummary } from "~/lib/comparison/entries";
import {
    comparisonPath,
    comparisonTwinPath,
    findComparison,
    firstSentence,
    groupComparisons,
    listComparisons,
    localeOfComparisonPath,
} from "~/lib/comparison/entries";
import { comparisonSchema } from "~/lib/comparison/schema";
import getLocaleFromRequest from "~/lib/intl/server";
import { alternateLinks } from "~/lib/seo";

const entry = (slug: string, lang: "de" | "en", tool: string, extra: Partial<ComparisonSummary> = {}): ComparisonSummary => ({
    checked: "2026-12-12",
    description: "d",
    draft: false,
    group: "scanner",
    lang,
    published: "2026-12-12",
    slug,
    sources: [{ label: "s", url: "https://example.com/" }],
    tags: [],
    title: `${tool} ${lang}`,
    tool,
    ...extra,
});

const FRONTMATTER = {
    checked: "2026-12-12",
    description: "Ein Satz.",
    group: "scanner",
    published: "2026-12-12",
    sources: [{ label: "Seite", url: "https://example.com/seite" }],
    title: "Titel",
    tool: "Werkzeug",
};

describe("the frontmatter of a comparison", () => {
    it("accepts a complete one and defaults the draft flag and the tags", () => {
        const parsed = comparisonSchema.parse(FRONTMATTER);

        expect(parsed.draft).toBe(false);
        expect(parsed.tags).toEqual([]);
    });

    it.each(["checked", "description", "group", "published", "sources", "title", "tool"])("fails when %s is missing", (key) => {
        const { [key]: _, ...rest } = FRONTMATTER as Record<string, unknown>;

        expect(comparisonSchema.safeParse(rest).success).toBe(false);
    });

    it("fails on a malformed date, an unknown group, no sources or a source without an address", () => {
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, checked: "12.12.2026" }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, checked: "2026-02-30" }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, checked: "2026-13-45" }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, published: "2026-12" }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, updated: "gestern" }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, group: "other" }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, sources: [] }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, sources: [{ label: "x", url: "not a url" }] }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, sources: [{ label: "", url: "https://example.com/" }] }).success).toBe(false);
        expect(comparisonSchema.safeParse({ ...FRONTMATTER, tool: " " }).success).toBe(false);
    });
});

describe("addresses and languages", () => {
    it("serves German under /vergleich and English under /en/compare", () => {
        expect(comparisonPath("de")).toBe("/vergleich");
        expect(comparisonPath("en", "a-b")).toBe("/en/compare/a-b");
    });

    it("lets the address of a comparison page force its language, and no other address", () => {
        expect(localeOfComparisonPath("/vergleich")).toBe("de");
        expect(localeOfComparisonPath("/vergleich/a")).toBe("de");
        expect(localeOfComparisonPath("/en/compare/a")).toBe("en");
        expect(localeOfComparisonPath("/comparet")).toBeUndefined();
        expect(localeOfComparisonPath("/blog/vergleich")).toBeUndefined();
    });

    it("answers a comparison page in the language of its address whatever the cookie and the browser say", () => {
        const request = (path: string) => new Request(`https://service.test${path}`, { headers: { "accept-language": "de-DE", cookie: "locale=de" } });

        expect(getLocaleFromRequest(request("/en/compare/a"))).toBe("en");
        expect(getLocaleFromRequest(request("/vergleich"))).toBe("de");
        expect(getLocaleFromRequest(new Request("https://service.test/legal-notice", { headers: { cookie: "locale=en" } }))).toBe("en");
    });

    it("maps a page to its twin in the other language", () => {
        expect(comparisonTwinPath("/vergleich/a", "en")).toBe("/en/compare/a");
        expect(comparisonTwinPath("/en/compare", "de")).toBe("/vergleich");
        expect(comparisonTwinPath("/blog/a", "en")).toBeUndefined();
    });

    it("names both languages and x-default (German) as alternates", () => {
        expect(alternateLinks({ de: "/vergleich/a", en: "/en/compare/a" })).toEqual([
            { href: `${SITE_URL}/vergleich/a`, hrefLang: "de", rel: "alternate" },
            { href: `${SITE_URL}/en/compare/a`, hrefLang: "en", rel: "alternate" },
            { href: `${SITE_URL}/vergleich/a`, hrefLang: "x-default", rel: "alternate" },
        ]);
    });
});

describe("listing and finding comparisons", () => {
    const all = [
        entry("zeta", "de", "Zeta"),
        entry("alpha", "de", "Alpha"),
        entry("alpha", "en", "Alpha"),
        entry("hidden", "de", "Hidden", { draft: true }),
        entry("only-english", "en", "Only English"),
    ];

    it("lists one language only, no drafts, by tool name", () => {
        expect(listComparisons(all, "de").map((e) => e.slug)).toEqual(["alpha", "zeta"]);
        expect(listComparisons(all, "en").map((e) => e.slug)).toEqual(["alpha", "only-english"]);
    });

    it("breaks a tie of tool names by slug", () => {
        const tied = [entry("b", "de", "Same"), entry("a", "de", "Same")];

        expect(listComparisons(tied, "de").map((e) => e.slug)).toEqual(["a", "b"]);
    });

    it("finds a draft only when drafts are served, and never in the other language", () => {
        expect(findComparison(all, "hidden", "de", { includeDrafts: false })).toBeUndefined();
        expect(findComparison(all, "hidden", "de", { includeDrafts: true })?.draft).toBe(true);
        expect(findComparison(all, "only-english", "de", { includeDrafts: true })).toBeUndefined();
    });
});

describe("the index groups", () => {
    it("puts the scanners before the banner platforms, keeps the order inside a group and leaves out an empty group", () => {
        const list = [entry("c", "de", "C", { group: "banner" }), entry("a", "de", "A"), entry("b", "de", "B")];

        expect(groupComparisons(list).map((s) => [s.group, s.entries.map((e) => e.slug)])).toEqual([
            ["scanner", ["a", "b"]],
            ["banner", ["c"]],
        ]);
        expect(groupComparisons([entry("a", "de", "A")]).map((s) => s.group)).toEqual(["scanner"]);
        expect(groupComparisons([])).toEqual([]);
    });

    it("takes the first sentence of a description", () => {
        expect(firstSentence("Erster Satz. Zweiter Satz.")).toBe("Erster Satz.");
        expect(firstSentence("Ohne Punkt")).toBe("Ohne Punkt");
        expect(firstSentence("Frage? Antwort.")).toBe("Frage?");
    });
});

describe("the files in content/vergleich", () => {
    const dir = fileURLToPath(new URL("../../content/vergleich/", import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith(".mdx"));
    const has = (name: string, key: string): boolean => new RegExp(`^${key}:`, "mu").test(readFileSync(`${dir}${name}`, "utf8"));

    it("has both languages of every comparison, because the address says the language and there is no fallback", () => {
        for (const name of files) {
            const parsed = parseContentPath(name);

            expect(parsed, name).toBeDefined();
            expect(files, name).toContain(parsed?.lang === "en" ? `${parsed.slug}.mdx` : `${parsed?.slug}.en.mdx`);
        }
    });

    it("gives every file the fields of the schema, and says its language only by its file name", () => {
        for (const name of files) {
            for (const key of ["checked", "description", "group", "published", "sources", "title", "tool"]) {
                expect(has(name, key), `${name}: ${key}`).toBe(true);
            }

            expect(has(name, "lang"), name).toBe(false);
        }
    });

    it("keeps the two sample files as drafts", () => {
        for (const name of files.filter((file) => file.startsWith("beispiel-werkzeug"))) {
            expect(readFileSync(`${dir}${name}`, "utf8"), name).toMatch(/^draft: true$/mu);
        }
    });
});
