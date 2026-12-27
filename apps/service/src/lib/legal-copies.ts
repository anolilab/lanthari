import type { BlogLocale } from "~/lib/blog/posts";

/** The binding German legal pages that have an English reading copy, and where the copy is. The German page keeps the visitor's language for its frame. */
export const LEGAL_COPIES: ReadonlyArray<{ de: string; en: string }> = [
    { de: "/privacy", en: "/en/privacy" },
    { de: "/terms", en: "/en/terms" },
];

/** The page the language switch goes to from a legal page with a copy, or `undefined` for any other path. */
export const legalTwinPath = (pathname: string, locale: BlogLocale): string | undefined => LEGAL_COPIES.find((page) => page.de === pathname || page.en === pathname)?.[locale];
