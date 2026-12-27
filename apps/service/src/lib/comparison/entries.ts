/**
 * The pure parts of the comparison section: which address serves which language, which comparisons the index lists and how it groups them.
 * Nothing here imports the generated collections, so a test can run it. `source.ts` feeds it the files.
 */

import type { BlogLocale } from "~/lib/blog/posts";
// Relative: `lib/collections.ts` loads this file (through `schema.ts`) while Vite compiles it, outside the `~` alias.
import { sectionAddress, sectionLocale, sectionTwin } from "../section-address";

export const COMPARISON_GROUPS = ["scanner", "banner"] as const;

export type ComparisonGroup = (typeof COMPARISON_GROUPS)[number];

/** The German section is `/vergleich`, the English one `/en/compare`: the path, not a cookie, says which language a page is in. */
const ADDRESS = sectionAddress({ de: "/vergleich", en: "/en/compare" }, "/");
const SECTION = ADDRESS.root;

export const comparisonPath = (locale: BlogLocale, slug?: string): string => (slug === undefined ? SECTION[locale] : `${SECTION[locale]}/${slug}`);

/** The language a path of the comparison section forces, or `undefined` for any other path. */
export const localeOfComparisonPath = (pathname: string): BlogLocale | undefined => sectionLocale(ADDRESS, pathname);

/** The same page in `locale` (`/vergleich/a` → `/en/compare/a`, `/en/compare` → `/vergleich`), or `undefined` outside the section. */
export const comparisonTwinPath = (pathname: string, locale: BlogLocale): string | undefined => sectionTwin(ADDRESS, pathname, locale);

export interface ComparisonSummary {
    /** ISO date on which the facts about the tool were read. */
    checked: string;
    description: string;
    draft: boolean;
    group: ComparisonGroup;
    lang: BlogLocale;
    /** ISO date. */
    published: string;
    slug: string;
    sources: ReadonlyArray<{ label: string; url: string }>;
    tags: readonly string[];
    title: string;
    tool: string;
    /** ISO date. */
    updated?: string;
}

/** The comparisons the index lists: the visitor's language only, no drafts, ordered by tool name (a tie by slug). */
export const listComparisons = <T extends ComparisonSummary>(entries: readonly T[], locale: BlogLocale): T[] =>
    entries.filter((entry) => entry.lang === locale && !entry.draft).toSorted((a, b) => a.tool.localeCompare(b.tool, locale) || a.slug.localeCompare(b.slug));

/** The comparison behind a slug in one language. A draft is found only when `includeDrafts` is set. */
export const findComparison = <T extends ComparisonSummary>(
    entries: readonly T[],
    slug: string,
    locale: BlogLocale,
    { includeDrafts }: { includeDrafts: boolean },
): T | undefined => entries.find((entry) => entry.slug === slug && entry.lang === locale && (includeDrafts || !entry.draft));

/** The index's sections, in the fixed order of `COMPARISON_GROUPS`; a group without an entry is left out. */
export const groupComparisons = <T extends ComparisonSummary>(entries: readonly T[]): Array<{ entries: T[]; group: ComparisonGroup }> =>
    COMPARISON_GROUPS.map((group) => ({ entries: entries.filter((entry) => entry.group === group), group })).filter((section) => section.entries.length > 0);

const SENTENCE_END = /(?<=[.!?])\s+/u;

/** The first sentence of a description, for the index's cards. A text without a full stop is returned whole. */
export const firstSentence = (text: string): string => text.split(SENTENCE_END)[0] ?? text;
