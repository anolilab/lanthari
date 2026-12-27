import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SERVICE_NAME, SITE_URL } from "~/brand";
import { blogPath, blogTwinPath, localeOfBlogPath } from "~/lib/blog/entries";
import { articleHead, articleJsonLd } from "~/lib/blog/head";
import { pageMeta } from "~/lib/seo";
import type { BlogPostSummary } from "~/lib/blog/posts";
import { countWords, findPost, listPosts, localeInput, localeSlugInput, readingMinutes, toBlogLocale } from "~/lib/blog/posts";
import { mdxEntries, parseContentPath } from "~/lib/content-path";

const post = (slug: string, lang: "de" | "en", published: string, extra: Partial<BlogPostSummary> = {}): BlogPostSummary => ({
    description: "d",
    draft: false,
    lang,
    published,
    slug,
    tags: [],
    title: `${slug} ${lang}`,
    ...extra,
});

describe("blog language and file names", () => {
    it("reads the site language as a blog language, German unless English", () => {
        expect(toBlogLocale("en")).toBe("en");
        expect(toBlogLocale("de")).toBe("de");
        expect(toBlogLocale(undefined)).toBe("de");
        expect(toBlogLocale("fr")).toBe("de");
    });

    it("takes the slug and the language from the file name", () => {
        expect(parseContentPath("a-b.mdx")).toEqual({ lang: "de", slug: "a-b" });
        expect(parseContentPath("a-b.en.mdx")).toEqual({ lang: "en", slug: "a-b" });
        expect(parseContentPath("README.txt")).toBeUndefined();
    });

    it("turns the documents that are named like a page into entries and leaves the others out", () => {
        const docs = [{ info: { path: "a.mdx" } }, { info: { path: "b.en.mdx" } }, { info: { path: "notes.txt" } }];

        expect(mdxEntries(docs, (doc, file) => `${file.lang}:${file.slug}:${doc.info.path}`)).toStrictEqual(["de:a:a.mdx", "en:b:b.en.mdx"]);
    });
});

describe("the addresses of the blog", () => {
    it("says the language in the path, and swaps it for the twin", () => {
        expect(blogPath("de")).toBe("/blog");
        expect(blogPath("en", "a")).toBe("/en/blog/a");
        expect(localeOfBlogPath("/blog/a")).toBe("de");
        expect(localeOfBlogPath("/en/blog")).toBe("en");
        expect(localeOfBlogPath("/en/blogs")).toBeUndefined();
        expect(blogTwinPath("/blog/a", "en")).toBe("/en/blog/a");
        expect(blogTwinPath("/en/blog/a", "de")).toBe("/blog/a");
        expect(blogTwinPath("/en/blog", "en")).toBe("/en/blog");
    });
});

describe("listPosts and findPost", () => {
    const all = [
        post("old", "de", "2026-01-01"),
        post("new", "de", "2026-12-12"),
        post("new", "en", "2026-12-12"),
        post("same-day-b", "de", "2026-06-01"),
        post("same-day-a", "de", "2026-06-01"),
        post("hidden", "de", "2026-12-30", { draft: true }),
    ];

    it("leaves out drafts and sorts the newest first, a tie by slug", () => {
        expect(listPosts(all, "de").map((p) => p.slug)).toEqual(["new", "same-day-a", "same-day-b", "old"]);
    });

    it("lists and finds the articles of the language only, with no fallback to the other one", () => {
        expect(listPosts(all, "en").map((p) => p.title)).toEqual(["new en"]);
        expect(findPost(all, "new", "en")?.lang).toBe("en");
        expect(findPost(all, "old", "en")).toBeUndefined();
    });

    it("finds a draft by its address, so it can render with noindex", () => {
        expect(findPost(all, "hidden", "de")?.draft).toBe(true);
        expect(findPost(all, "missing", "de")).toBeUndefined();
    });
});

describe("reading time", () => {
    it("counts words and rounds at 200 a minute, at least one minute", () => {
        expect(countWords("  eins zwei\ndrei ")).toBe(3);
        expect(readingMinutes(0)).toBe(1);
        expect(readingMinutes(500)).toBe(3);
        expect(readingMinutes(1000)).toBe(5);
    });
});

describe("page meta and blog head", () => {
    it("sets noindex only for a draft and the article type for an article", () => {
        const draft = pageMeta({ description: "d", locale: "de", noindex: true, path: "/blog/a", title: "t", type: "article" });
        const live = pageMeta({ description: "d", locale: "en", path: "/blog/a", title: "t", type: "article" });

        expect(draft).toContainEqual({ content: "noindex, follow", name: "robots" });
        expect(live.some((meta) => meta["name"] === "robots")).toBe(false);
        expect(live).toContainEqual({ content: "article", property: "og:type" });
        expect(live).toContainEqual({ content: "en_US", property: "og:locale" });
        expect(live).toContainEqual({ content: `${SITE_URL}/blog/a`, property: "og:url" });
        expect(live).toContainEqual({ content: `${SITE_URL}/og.png`, property: "og:image" });
    });

    it("writes Article structured data with the service or a named person as the author and the served language", () => {
        const data = articleJsonLd(post("a", "en", "2026-12-12"));

        expect(data).toMatchObject({
            "@type": "Article",
            author: { "@type": "Organization", name: SERVICE_NAME },
            dateModified: "2026-12-12",
            datePublished: "2026-12-12",
            inLanguage: "en",
        });
        expect(articleJsonLd(post("a", "de", "2026-12-12", { author: "Erika Muster" }))).toMatchObject({ author: { "@type": "Person", name: "Erika Muster" }, publisher: { name: SERVICE_NAME, url: SITE_URL } });
        expect(articleJsonLd(post("a", "de", "2026-12-12", { updated: "2026-12-20" }))).toMatchObject({ dateModified: "2026-12-20" });
    });
});

describe("the head of an article page", () => {
    it("has the canonical address, the share tags in the language of the file and the Article data", () => {
        const head = articleHead({ page: post("a", "en", "2026-12-12", { title: "Titel" }), path: "/blog/a" });

        expect(head.links).toStrictEqual([{ href: `${SITE_URL}/blog/a`, rel: "canonical" }]);
        expect(head.meta).toStrictEqual(pageMeta({ description: "d", locale: "en", path: "/blog/a", title: `Titel | ${SERVICE_NAME}`, type: "article" }));
        expect(JSON.parse(head.scripts[0]?.children ?? "{}")).toStrictEqual(articleJsonLd(post("a", "en", "2026-12-12", { title: "Titel" })));
        expect(head.scripts[0]?.type).toBe("application/ld+json");
    });

    it("keeps a draft out of search results", () => {
        expect(articleHead({ page: post("a", "de", "2026-12-12", { draft: true }), path: "/blog/a" }).meta).toContainEqual({ content: "noindex, follow", name: "robots" });
    });

    it("names both languages and x-default only when the page has a twin", () => {
        const page = post("a", "de", "2026-12-12");
        const twin = articleHead({ alternates: { de: "/vergleich/a", en: "/en/compare/a" }, page, path: "/vergleich/a" });

        expect(twin.links.filter((link) => link.rel === "alternate").map((link) => [link.href, link.hrefLang])).toStrictEqual([
            [`${SITE_URL}/vergleich/a`, "de"],
            [`${SITE_URL}/en/compare/a`, "en"],
            [`${SITE_URL}/vergleich/a`, "x-default"],
        ]);
        expect(articleHead({ page, path: "/vergleich/a" }).links).toHaveLength(1);
    });
});

describe("the validators of the server functions that take a language", () => {
    it("accept the two languages and refuse anything else", () => {
        expect(localeInput("de")).toBe("de");
        expect(localeInput("en")).toBe("en");
        expect(() => localeInput("fr")).toThrow("Unsupported language");
        expect(() => localeInput(undefined)).toThrow();
    });

    it("accept a language with a slug and refuse a missing slug or an unknown language", () => {
        expect(localeSlugInput({ locale: "en", slug: "a" })).toStrictEqual({ locale: "en", slug: "a" });
        expect(() => localeSlugInput({ locale: "en", slug: undefined as unknown as string })).toThrow("Missing slug");
        expect(() => localeSlugInput({ locale: "fr" as "de", slug: "a" })).toThrow("Unsupported language");
    });
});

describe("the articles in content/blog", () => {
    const dir = fileURLToPath(new URL("../../content/blog/", import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith(".mdx"));
    const frontmatter = (name: string, key: string): string | undefined =>
        new RegExp(`^${key}: "?([^"\\n]*)"?$`, "mu").exec(readFileSync(`${dir}${name}`, "utf8"))?.[1];

    it("has a translation of every article, and says its language only by its file name", () => {
        for (const name of files) {
            const parsed = parseContentPath(name);

            expect(parsed, name).toBeDefined();
            expect(frontmatter(name, "lang"), name).toBeUndefined();
            expect(files, name).toContain(parsed?.lang === "en" ? `${parsed.slug}.mdx` : `${parsed?.slug}.en.mdx`);
        }
    });

    it("gives every article a title, a description of about 155 characters and an ISO date", () => {
        for (const name of files) {
            expect(frontmatter(name, "title"), name).toBeTruthy();
            expect(frontmatter(name, "description")?.length, name).toBeGreaterThan(100);
            expect(frontmatter(name, "description")?.length, name).toBeLessThanOrEqual(170);
            expect(frontmatter(name, "published"), name).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
        }
    });

    // Text on a line of its own inside `<Cta>` becomes a paragraph inside the component's own one: invalid HTML, and React then rebuilds the page.
    it("keeps the text of the call to action on the line of its tag", () => {
        for (const folder of ["blog", "vergleich"]) {
            const directory = fileURLToPath(new URL(`../../content/${folder}/`, import.meta.url));

            for (const name of readdirSync(directory).filter((file) => file.endsWith(".mdx"))) {
                expect(readFileSync(`${directory}${name}`, "utf8"), name).not.toMatch(/<Cta[^>]*>[ \t]*\n/u);
            }
        }
    });
});
