/**
 * The pure parts of the topic pages: which topics there are, which address serves which language and how a page maps to its twin in the other
 * language. Nothing here imports a component or a generated collection, so a test can run it.
 */

import type { BlogLocale } from "~/lib/blog/posts";
import { sectionAddress, sectionLocale } from "~/lib/section-address";

export const TOPIC_IDS = ["accessibility", "cookie-banner", "legal-pages", "shop", "search", "technical"] as const;

export type TopicId = (typeof TOPIC_IDS)[number];

/** The German section is `/pruefen`, the English one `/en/checks`: the path, not a cookie, says which language a page is in. */
const ADDRESS = sectionAddress({ de: "/pruefen", en: "/en/checks" }, "/");
const SECTION = ADDRESS.root;

/** The last part of a topic's address in each language. The two differ, so the other language's address is looked up, never derived. */
export const TOPIC_SLUGS: Record<TopicId, Record<BlogLocale, string>> = {
    accessibility: { de: "barrierefreiheit", en: "accessibility" },
    "cookie-banner": { de: "cookie-banner", en: "cookie-banner" },
    "legal-pages": { de: "impressum-datenschutz", en: "legal-pages" },
    search: { de: "suche", en: "search" },
    shop: { de: "shop-pflichten", en: "shop-duties" },
    technical: { de: "technik", en: "technical-basics" },
};

export const topicPath = (locale: BlogLocale, id?: TopicId): string => (id === undefined ? SECTION[locale] : `${SECTION[locale]}/${TOPIC_SLUGS[id][locale]}`);

/** The topic behind a slug in one language, or `undefined` for a slug that belongs to none. */
export const topicIdOfSlug = (locale: BlogLocale, slug: string): TopicId | undefined => TOPIC_IDS.find((id) => TOPIC_SLUGS[id][locale] === slug);

/** The language a path of the topic section forces, or `undefined` for any other path (`/check` is the free check, not this section). */
export const localeOfTopicPath = (pathname: string): BlogLocale | undefined => sectionLocale(ADDRESS, pathname);

/** The same page in `locale` (`/pruefen/barrierefreiheit` → `/en/checks/accessibility`, `/en/checks` → `/pruefen`), or `undefined` outside the section. */
export const topicTwinPath = (pathname: string, locale: BlogLocale): string | undefined => {
    const match = ADDRESS.prefix.exec(pathname);
    const from = localeOfTopicPath(pathname);

    if (match === null || from === undefined) {
        return undefined;
    }

    const slug = pathname.slice(match[0].length).replace(/^\//u, "").replace(/\/$/u, "");
    const id = slug === "" ? undefined : topicIdOfSlug(from, slug);

    return topicPath(locale, id);
};

/** What the sitemap lists of the section: the index and each topic in both languages while the pages are indexed (`TOPIC_PAGES_INDEXED=1`), nothing otherwise. */
export const topicSitemapEntries = (enabled: boolean): Array<{ path: string }> =>
    enabled ? (["de", "en"] as const).flatMap((locale) => [{ path: topicPath(locale) }, ...TOPIC_IDS.map((id) => ({ path: topicPath(locale, id) }))]) : [];
