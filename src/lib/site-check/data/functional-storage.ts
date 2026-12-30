/**
 * Storage entries that a framework writes for the page to work and that say nothing about the visitor. The consent
 * rules leave them out: an entry that only restores the scroll position after a navigation neither identifies nor
 * tracks anyone, and reporting it as an entry the banner does not change is noise on every site built with that router.
 *
 * Add an entry only with the place where the framework's own source or documentation names the key. A name ending in `*`
 * matches every name that starts with what comes before it (the key carries the version of the scheme); any other name
 * matches exactly.
 */

interface FunctionalStorage {
    /** Why the entry is functional, and where the name comes from. */
    source: string;
    name: string;
}

const FUNCTIONAL_STORAGE: ReadonlyArray<FunctionalStorage> = [
    {
        name: "tsr-scroll-restoration-*",
        source: "TanStack Router, router-core `scroll-restoration.ts` (`storageKey`): scroll positions kept in session storage across navigations",
    },
];

const isFunctionalStorageName = (name: string): boolean =>
    FUNCTIONAL_STORAGE.some((entry) => (entry.name.endsWith("*") ? name.startsWith(entry.name.slice(0, -1)) : name === entry.name));

export type { FunctionalStorage };
export { FUNCTIONAL_STORAGE, isFunctionalStorageName };
