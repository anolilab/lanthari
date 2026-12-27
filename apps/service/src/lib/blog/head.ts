import { SERVICE_NAME, SITE_URL } from "~/brand";
import { alternateLinks, canonicalLink, jsonLdScript, pageMeta } from "~/lib/seo";

import type { BlogPostSummary } from "./posts";

/** The `Article` structured data of one article. The author is the person the article names, or else the service. */
export const articleJsonLd = (post: Pick<BlogPostSummary, "author" | "description" | "lang" | "published" | "title" | "updated">): Record<string, unknown> => ({
    "@context": "https://schema.org",
    "@type": "Article",
    author: post.author === undefined ? { "@type": "Organization", name: SERVICE_NAME } : { "@type": "Person", name: post.author },
    dateModified: post.updated ?? post.published,
    datePublished: post.published,
    description: post.description,
    headline: post.title,
    inLanguage: post.lang,
    publisher: { "@type": "Organization", name: SERVICE_NAME, url: SITE_URL },
});

/**
 * The head of an article page, a blog post or a comparison: title and description, canonical, share tags in the language of the file served, `noindex`
 * for a draft, and the `Article` data. `alternates` are the two addresses of a page that exists in both languages; a page without a twin has none, because
 * they would point at a 404.
 */
export const articleHead = ({ alternates, page, path }: { alternates?: { de: string; en: string }; page: BlogPostSummary; path: string }) => ({
    links: [canonicalLink(path), ...(alternates === undefined ? [] : alternateLinks(alternates))],
    meta: pageMeta({
        description: page.description,
        locale: page.lang,
        noindex: page.draft,
        path,
        title: `${page.title} | ${SERVICE_NAME}`,
        type: "article",
    }),
    scripts: [jsonLdScript(articleJsonLd(page))],
});
