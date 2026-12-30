/** Where the blog is: German at `/blog`, English at `/en/blog`, with the same slug in both. The path, not a cookie, says which language it is in. */
import { sectionAddress, sectionLocale, sectionTwin } from "~/lib/section-address";

import type { BlogLocale } from "./posts";

const ADDRESS = sectionAddress({ de: "/blog", en: "/en/blog" }, "/");

export const blogPath = (locale: BlogLocale, slug?: string): string => (slug === undefined ? ADDRESS.root[locale] : `${ADDRESS.root[locale]}/${slug}`);

/** The language a path of the blog forces, or `undefined` for any other path. */
export const localeOfBlogPath = (pathname: string): BlogLocale | undefined => sectionLocale(ADDRESS, pathname);

/** The same page in `locale` (`/blog/a` → `/en/blog/a`), or `undefined` outside the blog. */
export const blogTwinPath = (pathname: string, locale: BlogLocale): string | undefined => sectionTwin(ADDRESS, pathname, locale);
