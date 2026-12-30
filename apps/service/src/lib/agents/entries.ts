/**
 * The pure parts of the agent pages: which address serves which language, the Markdown twin of each page and how a page maps to its twin in
 * the other language. Nothing here imports a component, so the server, the sitemap and the tests can use it. The API reference sits beside the
 * agent page, not under `/api/`, which `robots.txt` disallows.
 */

import type { BlogLocale } from "~/lib/blog/posts";
import { sectionAddress, sectionLocale, sectionTwin } from "~/lib/section-address";

export type AgentPage = "agents" | "api";

/** The German section is `/ki-agenten`, the English one `/en/agents`: the path, not a cookie, says which language a page is in. */
const ADDRESS = sectionAddress({ de: "/ki-agenten", en: "/en/agents" }, "./");
const SECTION = ADDRESS.root;

export const agentPath = (locale: BlogLocale, page: AgentPage = "agents"): string => (page === "api" ? `${SECTION[locale]}/api` : SECTION[locale]);

/** The plain-text twin of the agent page for an agent to fetch: `/ki-agenten.md`, `/en/agents.md`. */
export const agentMarkdownPath = (locale: BlogLocale): string => `${SECTION[locale]}.md`;

/** Where each language's pages are, in the order the sitemap lists them. */
export const agentSitemapEntries = (enabled: boolean): Array<{ path: string }> =>
    enabled ? (["de", "en"] as const).flatMap((locale) => [{ path: agentPath(locale) }, { path: agentPath(locale, "api") }]) : [];

/** The language a path of the agent section forces (the pages, the API reference and the Markdown twin), or `undefined` for any other path. */
export const localeOfAgentPath = (pathname: string): BlogLocale | undefined => sectionLocale(ADDRESS, pathname);

/** The same page in `locale` (`/ki-agenten/api` → `/en/agents/api`, `/en/agents.md` → `/ki-agenten.md`), or `undefined` outside the section. */
export const agentTwinPath = (pathname: string, locale: BlogLocale): string | undefined => sectionTwin(ADDRESS, pathname, locale);
