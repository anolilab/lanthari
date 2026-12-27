import type { I18n } from "@lingui/core";

import { SERVICE_NAME } from "~/brand";
import { articleHead } from "~/lib/blog/head";
import type { BlogLocale } from "~/lib/blog/posts";
import { comparisonPath } from "~/lib/comparison/entries";
import type { Comparison } from "~/lib/comparison/source";
import { alternateLinks, canonicalLink, pageMeta } from "~/lib/seo";

import { COMPARISONS_INTRO, COMPARISONS_TITLE } from "./comparison-index";

/** The heads, apart from the route module, which loads the compiled pages and cannot be imported in a test. */

const INDEX_PATHS = { de: comparisonPath("de"), en: comparisonPath("en") };

/** An index with no page to list is not worth a search result: it is `noindex` until the first comparison is published. */
export const comparisonIndexHead = ({ entries, i18n, locale }: { entries: readonly Comparison[] | undefined; i18n: I18n; locale: BlogLocale }) => ({
    links: [canonicalLink(comparisonPath(locale)), ...alternateLinks(INDEX_PATHS)],
    meta: pageMeta({
        description: i18n._(COMPARISONS_INTRO),
        locale,
        noindex: entries?.length === 0,
        path: comparisonPath(locale),
        title: `${i18n._(COMPARISONS_TITLE)} | ${SERVICE_NAME}`,
        type: "website",
    }),
});

/** The head of a comparison page. A language version without a twin has no alternates: they would point at a 404. */
export const comparisonHead = (found: { page: Comparison; twin: boolean } | undefined) => {
    if (found === undefined) {
        return {};
    }

    const { page, twin } = found;

    return articleHead({ alternates: twin ? { de: comparisonPath("de", page.slug), en: comparisonPath("en", page.slug) } : undefined, page, path: comparisonPath(page.lang, page.slug) });
};
