import { pageSchema } from "fumadocs-core/source/schema";
import * as z from "zod";

import { COMPARISON_GROUPS } from "./entries";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** A date such as 2026-02-30 matches the pattern but is not a day; `new Date` rolls it over or rejects it, so the round trip must give the same text back. */
const isRealDate = (value: string): boolean => {
    const date = new Date(`${value}T12:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

const isoDate = z.string().trim().regex(ISO_DATE, "must be a date as YYYY-MM-DD").refine(isRealDate, "must be a real calendar date");

/**
 * The frontmatter of `content/vergleich/<slug>.mdx` and `<slug>.en.mdx`. A missing or malformed field fails the build.
 * It lives here, not in `lib/collections.ts`, so a test can run the same validation.
 */
export const comparisonSchema = pageSchema.extend({
    /** The date the facts about the tool were read; shown under the title. */
    checked: isoDate,
    description: z.string().trim().min(1),
    /** A draft stays out of the index and the sitemap, and is not served by a production build. */
    draft: z.boolean().default(false),
    group: z.enum(COMPARISON_GROUPS),
    published: isoDate,
    /** Where the facts come from; listed at the end of the page. */
    sources: z.array(z.object({ label: z.string().trim().min(1), url: z.url() })).min(1),
    tags: z.array(z.string().trim()).default([]),
    title: z.string().trim().min(1),
    /** The compared tool's name. */
    tool: z.string().trim().min(1),
    updated: isoDate.optional(),
});
