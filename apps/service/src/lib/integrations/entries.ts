/** Where the integrations page is: German at `/integrationen`, English at `/en/integrations`. The path, not a cookie, says which language it is in. */
import type { BlogLocale } from "~/lib/blog/posts";
import { sectionAddress, sectionLocale, sectionTwin } from "~/lib/section-address";

const ADDRESS = sectionAddress({ de: "/integrationen", en: "/en/integrations" }, "/");

export const integrationsPath = (locale: BlogLocale): string => ADDRESS.root[locale];

export const localeOfIntegrationsPath = (pathname: string): BlogLocale | undefined => sectionLocale(ADDRESS, pathname);

export const integrationsTwinPath = (pathname: string, locale: BlogLocale): string | undefined => sectionTwin(ADDRESS, pathname, locale);
