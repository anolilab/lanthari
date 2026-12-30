/**
 * The public pages that are no section of their own, and where each language of them is: German at its plain address, English at the same address
 * under `/en`. The path, not a cookie, says which language a page is in. Nothing here imports a component, so the worker, the sitemap and the tests can use it.
 */

import type { BlogLocale } from "../blog/posts";

const PAGES = {
    check: "/check",
    "example-report": "/example-report",
    home: "/",
    "ruleset-changes": "/ruleset-changes",
} as const;

export type PublicPageId = keyof typeof PAGES;

const PAGE_IDS = Object.keys(PAGES) as PublicPageId[];

export const pagePath = (locale: BlogLocale, id: PublicPageId): string => {
    const path = PAGES[id];

    if (locale === "de") {
        return path;
    }

    return path === "/" ? "/en" : `/en${path}`;
};

export const pagePaths = (id: PublicPageId): Record<BlogLocale, string> => ({ de: pagePath("de", id), en: pagePath("en", id) });

const withoutEndSlash = (pathname: string): string => (pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);

/** The page behind a path in either language, or `undefined`. A stored result (`/check/<token>`) is none of them. */
export const pageOfPath = (pathname: string): { id: PublicPageId; locale: BlogLocale } | undefined => {
    const path = withoutEndSlash(pathname);

    return PAGE_IDS.flatMap((id) => (["de", "en"] as const).map((locale) => ({ id, locale }))).find(({ id, locale }) => pagePath(locale, id) === path);
};

export const localeOfPagePath = (pathname: string): BlogLocale | undefined => pageOfPath(pathname)?.locale;

/** The same page in `locale` (`/check` → `/en/check`), or `undefined` for any other path. */
export const pageTwinPath = (pathname: string, locale: BlogLocale): string | undefined => {
    const page = pageOfPath(pathname);

    return page === undefined ? undefined : pagePath(locale, page.id);
};
