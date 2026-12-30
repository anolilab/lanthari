/** Where the support page is: German at `/hilfe`, English at `/en/support`. The path, not a cookie, says which language it is in. */
import type { BlogLocale } from "~/lib/blog/posts";
import { sectionAddress, sectionLocale, sectionTwin } from "~/lib/section-address";

const ADDRESS = sectionAddress({ de: "/hilfe", en: "/en/support" }, "/");

export const supportPath = (locale: BlogLocale): string => ADDRESS.root[locale];

export const localeOfSupportPath = (pathname: string): BlogLocale | undefined => sectionLocale(ADDRESS, pathname);

export const supportTwinPath = (pathname: string, locale: BlogLocale): string | undefined => sectionTwin(ADDRESS, pathname, locale);
