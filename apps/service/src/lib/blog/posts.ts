/**
 * The pure parts of the blog: which file a slug stands for, which articles the list shows and in what order. Nothing here
 * imports the generated collections, so a test can run it. `source.ts` feeds it the articles.
 */

export type BlogLocale = "de" | "en";

const BLOG_LOCALES: readonly BlogLocale[] = ["de", "en"];

export const isBlogLocale = (value: unknown): value is BlogLocale => BLOG_LOCALES.some((locale) => locale === value);

/** The site's language as a blog language: English reads English, everything else reads German (the source language). */
export const toBlogLocale = (locale: string | undefined): BlogLocale => (locale === "en" ? "en" : "de");

/** The validator of a server function that takes a language: anything else is refused. */
export const localeInput = (input: unknown): BlogLocale => {
    if (!isBlogLocale(input)) {
        throw new Error("Unsupported language");
    }

    return input;
};

/** The validator of a server function that takes a language and the slug of one page. */
export const localeSlugInput = (input: { locale: BlogLocale; slug: string }): { locale: BlogLocale; slug: string } => {
    if (typeof input.slug !== "string") {
        throw new TypeError("Missing slug");
    }

    return { locale: localeInput(input.locale), slug: input.slug };
};

export interface BlogPostSummary {
    /** The person who wrote it; without one the service is the author. */
    author?: string;
    description: string;
    draft: boolean;
    /** The language of the file, and with it of the address. */
    lang: BlogLocale;
    /** ISO date. */
    published: string;
    slug: string;
    tags: readonly string[];
    title: string;
    /** ISO date. */
    updated?: string;
}

/** The articles the list of a language shows: no drafts, the newest first (a tie keeps slug order). */
export const listPosts = <T extends BlogPostSummary>(entries: readonly T[], locale: BlogLocale): T[] =>
    entries.filter((entry) => entry.lang === locale && !entry.draft).toSorted((a, b) => b.published.localeCompare(a.published) || a.slug.localeCompare(b.slug));

/** The article behind a slug in one language, drafts included (a draft is reachable by its address, with `noindex`). */
export const findPost = <T extends BlogPostSummary>(entries: readonly T[], slug: string, locale: BlogLocale): T | undefined =>
    entries.find((entry) => entry.slug === slug && entry.lang === locale);

const WORDS_PER_MINUTE = 200;
const WHITESPACE = /\s+/u;

export const countWords = (text: string): number => text.split(WHITESPACE).filter(Boolean).length;

/** Reading time at 200 words a minute, never under one minute. */
export const readingMinutes = (words: number): number => Math.max(1, Math.round(words / WORDS_PER_MINUTE));
