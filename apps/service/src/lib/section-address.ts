/**
 * What every public section with its own address in each language shares: the German section is at one root, the English one at another, and the
 * path, not a cookie, says which language a page is in. Nothing here imports a component, so the server, the sitemap and the tests can use it.
 */

import type { BlogLocale } from "~/lib/blog/posts";

export interface SectionAddress {
    /** The root of the section's address as a regular expression: the root in either language, followed by the end of the path or `boundary`. */
    prefix: RegExp;
    root: Record<BlogLocale, string>;
}

/** `boundary` is what may follow the root for a path to belong to the section: `/` for pages, `./` for the agent section, whose Markdown twin is `<root>.md`. */
export const sectionAddress = (root: Record<BlogLocale, string>, boundary: "/" | "./"): SectionAddress => ({
    prefix: new RegExp(`^(?<root>${root.de}|${root.en})(?=[${boundary}]|$)`, "u"),
    root,
});

/** The language a path of the section forces, or `undefined` for any other path. */
export const sectionLocale = (address: SectionAddress, pathname: string): BlogLocale | undefined => {
    const root = address.prefix.exec(pathname)?.groups?.["root"];

    if (root === undefined) {
        return undefined;
    }

    return root === address.root.en ? "en" : "de";
};

/** The same page in `locale` with the root swapped (`/vergleich/a` → `/en/compare/a`), or `undefined` outside the section. */
export const sectionTwin = (address: SectionAddress, pathname: string, locale: BlogLocale): string | undefined =>
    address.prefix.test(pathname) ? pathname.replace(address.prefix, address.root[locale]) : undefined;
