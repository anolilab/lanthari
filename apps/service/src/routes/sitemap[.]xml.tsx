import { createFileRoute } from "@tanstack/react-router";

import { SITE_URL } from "~/brand";
import { RULE_CHANGES } from "~/content/rule-changes";
import type { BlogLocale } from "~/lib/blog/posts";
import { listBlogPosts } from "~/lib/blog/source";
import { listComparisonPages } from "~/lib/comparison/source";
import { readSiteFlags } from "~/lib/read-site-flags";
import { pagePath } from "~/lib/pages/entries";
import { publicSitemapEntries } from "~/lib/sections";
import { buildSitemap } from "~/lib/sitemap";

/** The pages worth finding in a search: the start page, the free check, the sample report, the rule changes, the blog, the comparisons, while `TOPIC_PAGES_INDEXED=1` the topic pages of the free check and, while the MCP server is on, the agent pages and the API reference. The legal pages are not listed (they are noindex). */
const PAGES: ReadonlyArray<{ lastmod?: string; path: string }> = (["de", "en"] as const).flatMap((locale) => [
    { path: pagePath(locale, "home") },
    { path: pagePath(locale, "check") },
    { path: pagePath(locale, "example-report") },
    { lastmod: RULE_CHANGES[0]?.date, path: pagePath(locale, "ruleset-changes") },
]);

// Built on every request, so a new article appears without editing a file.
export const Route = createFileRoute("/sitemap.xml")({
    server: {
        handlers: {
            GET: async () => {
                const articlesOf = async (locale: BlogLocale) => (await listBlogPosts(locale)).map((post) => ({ lastmod: post.updated ?? post.published, slug: post.slug }));
                const comparisonsOf = (locale: BlogLocale) => listComparisonPages(locale).map((page) => ({ lastmod: page.updated ?? page.checked, slug: page.slug }));
                const entries = [
                    ...PAGES,
                    ...publicSitemapEntries({ articles: { de: await articlesOf("de"), en: await articlesOf("en") }, comparisons: { de: comparisonsOf("de"), en: comparisonsOf("en") }, flags: await readSiteFlags() }),
                ];

                return new Response(buildSitemap(SITE_URL, entries), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
            },
        },
    },
});
