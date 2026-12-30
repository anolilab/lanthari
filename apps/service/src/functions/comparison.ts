import { createServerFn } from "@tanstack/react-start";

import { localeInput, localeSlugInput } from "~/lib/blog/posts";
import { getComparison, listComparisonPages } from "~/lib/comparison/source";

/** The comparisons in the language of the address (`/vergleich` German, `/en/compare` English). The files live in the build, so this reads no database. */
export const fetchComparisonList = createServerFn({ method: "GET" })
    .validator(localeInput)
    .handler(async ({ data: locale }) => listComparisonPages(locale));

/** One comparison in the language of the address, or `null` for an unknown slug; `twin` says whether the other language has it too. */
export const fetchComparison = createServerFn({ method: "GET" })
    .validator(localeSlugInput)
    .handler(async ({ data: { locale, slug } }) => getComparison(slug, locale) ?? null);
