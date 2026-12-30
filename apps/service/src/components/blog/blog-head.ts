import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { SERVICE_NAME } from "~/brand";
import { blogPath } from "~/lib/blog/entries";
import { articleHead } from "~/lib/blog/head";
import type { BlogLocale } from "~/lib/blog/posts";
import type { BlogArticle } from "~/lib/blog/source";
import { alternateLinks, canonicalLink, pageMeta } from "~/lib/seo";

/** The heads, apart from the route module, which loads the compiled articles and cannot be imported in a test. */

const BLOG_TITLE = msg`Blog über Website-Checks`;
export const BLOG_DESCRIPTION = msg`Artikel dazu, was ein Website-Check von außen beobachten kann und was nicht.`;

const bothLanguages = (slug?: string): { de: string; en: string } => ({ de: blogPath("de", slug), en: blogPath("en", slug) });

export const blogIndexHead = ({ i18n, locale }: { i18n: I18n; locale: BlogLocale }) => ({
    links: [canonicalLink(blogPath(locale)), ...alternateLinks(bothLanguages())],
    meta: pageMeta({
        description: i18n._(BLOG_DESCRIPTION),
        locale,
        path: blogPath(locale),
        title: `${i18n._(BLOG_TITLE)} | ${SERVICE_NAME}`,
        type: "website",
    }),
});

/** The head of an article. An article whose other language is missing or still a draft names no alternates. */
export const blogPostHead = (found: BlogArticle | undefined) =>
    found === undefined
        ? {}
        : articleHead({ alternates: found.twin ? bothLanguages(found.post.slug) : undefined, page: found.post, path: blogPath(found.post.lang, found.post.slug) });
