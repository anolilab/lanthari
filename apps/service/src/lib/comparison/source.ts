// Server only: import this from the handlers of `createServerFn`, never from a component.
import type { BlogLocale } from "~/lib/blog/posts";
import { vergleich } from "~/lib/collections";
import { mdxEntries } from "~/lib/content-path";

import type { ComparisonSummary } from "./entries";
import { findComparison, listComparisons } from "./entries";

export interface Comparison extends ComparisonSummary {
    /** The key of the compiled page in the browser collection (the file name, e.g. `tool.en.mdx`). */
    path: string;
}

/** A production build serves no draft; the dev server and the tests do. */
const includeDrafts = !import.meta.env.PROD;

const entries = (): Comparison[] =>
    mdxEntries(vergleich.entries, (doc, { lang, slug }) => ({
        checked: doc.checked,
        description: doc.description,
        draft: doc.draft,
        group: doc.group,
        lang,
        path: doc.info.path,
        published: doc.published,
        slug,
        sources: doc.sources,
        tags: doc.tags,
        title: doc.title,
        tool: doc.tool,
        ...(doc.updated === undefined ? {} : { updated: doc.updated }),
    }));

/** The comparisons the index lists for a language, by tool name. */
export const listComparisonPages = (locale: BlogLocale): Comparison[] => listComparisons(entries(), locale);

/** The comparison behind a slug in one language, and whether the other language has it too. `undefined` for an unknown slug. */
export const getComparison = (slug: string, locale: BlogLocale): { page: Comparison; twin: boolean } | undefined => {
    const all = entries();
    const page = findComparison(all, slug, locale, { includeDrafts });

    if (page === undefined) {
        return undefined;
    }

    return { page, twin: findComparison(all, slug, locale === "en" ? "de" : "en", { includeDrafts }) !== undefined };
};
