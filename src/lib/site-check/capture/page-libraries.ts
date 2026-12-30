import type { PageLibrary } from "@/lib/site-check/data/page-libraries";
import type { BrowserLibraries } from "@/lib/site-check/http-types";
import { urlKey } from "@/lib/site-check/scan/scan";
import type { CapturedLibrary, ConsentCapture } from "@/lib/site-check/snapshot";

/**
 * The versions the running page itself states for the libraries of `data/page-libraries.ts`. That finds a library in a bundle or behind an
 * address without a version. A bundle that keeps the library to itself has no global, so an empty list does not say that the page loads
 * none. Runs inside the page, so it uses nothing from this file; it calls no function of the page and changes nothing.
 */
const collectLibraries = (libraries: readonly PageLibrary[]): CapturedLibrary[] => {
    const read = (path: string): unknown => {
        try {
            let value: unknown = window;

            for (const key of path.split(".")) {
                value = (value as Record<string, unknown> | null | undefined)?.[key];
            }

            return value;
        } catch {
            // A getter of the page threw.
            return undefined;
        }
    };
    const found: CapturedLibrary[] = [];

    for (const { attribute, lacks, name, needs, paths } of libraries) {
        if ((lacks !== undefined && read(lacks) !== undefined) || (needs !== undefined && needs.every((path) => read(path) === undefined))) {
            continue;
        }

        const values = [
            ...paths.map((path) => read(path)),
            attribute === undefined ? undefined : document.querySelector(`[${attribute}]`)?.getAttribute(attribute),
        ];

        for (const value of values) {
            const version = typeof value === "string" ? /^\d{1,4}\.\d{1,4}(?:\.\d{1,4})?/.exec(value)?.[0] : undefined;

            if (version !== undefined) {
                found.push({ library: name, version });
                break;
            }
        }
    }

    return found;
};

/** The libraries the first load of `none` read on the start page, or undefined when there is no such read of the page the rules judge. */
const browserLibrariesOf = (capture: ConsentCapture, startUrl: string | undefined): BrowserLibraries | undefined => {
    const { none } = capture.states;
    const first = none.status === "captured" ? none.snapshots.find((snapshot) => snapshot.phase === "first-load") : undefined;

    if (startUrl === undefined || first?.libraries === undefined || first.challengePage || urlKey(first.url) !== urlKey(startUrl)) {
        return undefined;
    }

    return { items: first.libraries, page: startUrl };
};

export { browserLibrariesOf, collectLibraries };
