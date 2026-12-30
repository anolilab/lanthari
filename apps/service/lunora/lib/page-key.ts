/**
 * What identifies a page of a website, however its address is written: the host without `www.` (and without the case of the host),
 * the path without trailing slashes, and the query without the parameters that only choose the language (`locale`, `lang`, `language`,
 * `hl`, `l` with a language tag as value). No scheme, no fragment. It is the engine's `urlKey` (`scan/scan.ts`); both test
 * suites assert the same fixtures. The page list stores it on every row, so a page is found by one indexed read whether the sitemap
 * wrote it with `http`, with `www.`, or with a trailing slash, and however the site redirects it.
 */
const WWW = /^www\./;

const withoutTrailingSlashes = (path: string): string => {
    let end = path.length;

    while (end > 0 && path.charAt(end - 1) === "/") {
        end -= 1;
    }

    return path.slice(0, end);
};

/** The engine's `LANGUAGE_PARAMETERS` and `LANGUAGE_TAG` (`src/lib/site-check/scan/scan.ts`): change them together. */
const LANGUAGE_PARAMETERS: ReadonlySet<string> = new Set(["hl", "l", "lang", "language", "locale"]);

const LANGUAGE_TAG = /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i;

/** The query without the language switches, the other parameters as written; empty when nothing else is left. */
const withoutLanguageParameters = (search: string): string => {
    const kept = search
        .slice(1)
        .split("&")
        .filter((part) => {
            const at = part.indexOf("=");

            return at < 0 || !(LANGUAGE_PARAMETERS.has(part.slice(0, at).toLowerCase()) && LANGUAGE_TAG.test(part.slice(at + 1)));
        });

    return kept.length === 0 || kept.every((part) => part === "") ? "" : `?${kept.join("&")}`;
};

/** The key of a page address; an address that is not a URL is its own key. */
export const pageKey = (address: string): string => {
    if (!URL.canParse(address)) {
        return address;
    }

    const url = new URL(address);

    return `${url.hostname.toLowerCase().replace(WWW, "")}${withoutTrailingSlashes(url.pathname)}${url.search === "" ? "" : withoutLanguageParameters(url.search)}`;
};
