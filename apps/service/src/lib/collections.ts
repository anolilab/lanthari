// The MDX collections, compiled by the `fumadocs-mdx` Vite plugin. In the browser only `client()` has content: `entries` is empty there.
import { pageSchema } from "fumadocs-core/source/schema";
import { defineCollections } from "fumadocs-mdx/macro";
import * as z from "zod";

import { comparisonSchema } from "./comparison/schema";

/**
 * The blog: `content/blog/<slug>.mdx` is the German article, `<slug>.en.mdx` its English version. The address says
 * the language (`/blog/<slug>`, `/en/blog/<slug>`), and the file name is the only place that says which language an article is in (see `src/lib/blog/source.ts`).
 */
export const blog = defineCollections({
    // Each article's body is its own chunk, loaded when the article is opened. The list reads the frontmatter, and the body only for the reading time.
    async: true,
    dir: "./content/blog",
    schema: pageSchema.extend({
        /** The person who wrote the article. Without one the service is the author. */
        author: z.string().trim().optional(),
        description: z.string().trim(),
        /** A draft renders with `noindex` and stays out of the list. */
        draft: z.boolean().default(false),
        /** ISO date of the first publication, e.g. 2026-12-12. */
        published: z.string().trim(),
        tags: z.array(z.string().trim()).default([]),
        title: z.string().trim(),
        /** ISO date of the last substantive change. */
        updated: z.string().trim().optional(),
    }),
    type: "doc",
});

/**
 * The comparisons: `content/vergleich/<slug>.mdx` (German) and `<slug>.en.mdx`. As in the blog, the address says the language
 * (`/vergleich/<slug>`, `/en/compare/<slug>`), so a page needs both files. The frontmatter is checked by `src/lib/comparison/schema.ts`.
 */
export const vergleich = defineCollections({
    async: true,
    dir: "./content/vergleich",
    schema: comparisonSchema,
    type: "doc",
});
