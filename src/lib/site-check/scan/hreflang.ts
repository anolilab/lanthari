import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { parsedBody } from "@/lib/site-check/scan/html";
import { exactUrlKey, pagesWithRole } from "@/lib/site-check/scan/scan";
import { parseSitemapAlternates } from "@/lib/site-check/scan/sitemap";

/**
 * The hreflang annotations of a page: the `link rel="alternate" hreflang` elements of its head and the `xhtml:link` entries
 * of the sitemap files the check read, which Google treats as one set (Search Central, "Tell Google about localized versions
 * of your page"). Reading is per page, so a rule can say what a page names and whether the page it names names it back.
 */

interface Alternate {
    /** The `hreflang` value as written. */
    code: string;
    /** The address as `exactUrlKey` names a page, so two spellings of one address are one. A language switch in the query is kept: a language version is a page of its own here. */
    key: string;
    /** The absolute address. */
    url: string;
}

const MAX_NAMED = 3;
/** At most this many alternates one page names, head and sitemap together. A page that names more is cut, not judged on a part. */
const MAX_ALTERNATES = 200;
/** At most this many alternates are kept from all sitemap files of a scan: the check judges a few hundred pages, not a sitemap's 50,000 entries. */
const MAX_SITEMAP_ALTERNATES = 20_000;
const LANGUAGE_REGION = /^([a-z]{2})(?:-([a-z]{4}))?(?:-([a-z]{2}))?$/i;
/** Region codes that look valid and that Google says have no effect in an annotation. */
const IGNORED_REGIONS = new Set(["EU", "UK", "UN"]);
const X_DEFAULT = "x-default";
const BACKTICK = /`/g;

const hasName = (type: "language" | "region" | "script", code: string): boolean => {
    try {
        return new Intl.DisplayNames(["en"], { fallback: "none", type }).of(code) !== undefined;
    } catch {
        return false;
    }
};

/**
 * Whether a value names a language (ISO 639-1), optionally with a script (ISO 15924) and a region (ISO 3166-1 alpha-2), or is
 * `x-default`. A region alone, a three-letter language and `EU`, `UN` and `UK` are not.
 */
const isValidHreflang = (code: string): boolean => {
    if (code.toLowerCase() === X_DEFAULT) {
        return true;
    }

    const match = LANGUAGE_REGION.exec(code);

    if (match === null) {
        return false;
    }

    const [, language = "", script, region] = match;

    return (
        hasName("language", language) &&
        (script === undefined || hasName("script", script)) &&
        (region === undefined || (!IGNORED_REGIONS.has(region.toUpperCase()) && hasName("region", region.toUpperCase())))
    );
};

const isXDefault = (code: string): boolean => code.toLowerCase() === X_DEFAULT;

/** The language part of a code, lower case; `x-default` has none. */
const languageOf = (code: string): string => (isXDefault(code) ? "" : (code.split("-", 1)[0] ?? "").toLowerCase());

const alternateOf = (code: string, href: string, base: string): Alternate | undefined => {
    const key = href.trim() === "" || !URL.canParse(href, base) ? undefined : exactUrlKey(new URL(href, base).href);

    return key === undefined ? undefined : { code, key, url: new URL(href, base).href };
};

const sitemapCache = new WeakMap<HttpScan, Map<string, Alternate[]>>();

/** Adds the alternates of one sitemap entry to `list`, as many as the page and the scan still have room for. Returns how many it added. */
const appendAlternates = (list: Alternate[], entry: { alternates: { code: string; href: string }[]; loc: string }, room: number): number => {
    let added = 0;

    for (const { code, href } of entry.alternates) {
        const alternate = list.length < MAX_ALTERNATES && added < room ? alternateOf(code, href, entry.loc) : undefined;

        if (alternate !== undefined) {
            list.push(alternate);
            added += 1;
        }
    }

    return added;
};

/** The alternates the sitemap files name, by the address of the page they are listed for. */
const sitemapAlternates = (scan: HttpScan): Map<string, Alternate[]> => {
    const cached = sitemapCache.get(scan);

    if (cached) {
        return cached;
    }

    const byPage = new Map<string, Alternate[]>();
    let kept = 0;

    for (const file of pagesWithRole(scan, "sitemap")) {
        for (const entry of parseSitemapAlternates(file.body)) {
            const key = exactUrlKey(entry.loc);
            const list = byPage.get(key ?? "") ?? [];

            if (key !== undefined) {
                kept += appendAlternates(list, entry, MAX_SITEMAP_ALTERNATES - kept);
                byPage.set(key, list);
            }
        }
    }

    sitemapCache.set(scan, byPage);

    return byPage;
};

/** The alternates of each page of a scan: they depend on the scan, since its sitemap files add to the page's own markup. */
const pageCache = new WeakMap<HttpScan, WeakMap<PageResponse, Alternate[]>>();

/** Every alternate a page names, in its head or in the sitemap, each language and address once, at most `MAX_ALTERNATES`. Computed once for each page. */
const alternatesOf = (scan: HttpScan, page: PageResponse): Alternate[] => {
    const pages = pageCache.get(scan) ?? new WeakMap<PageResponse, Alternate[]>();
    const cached = pages.get(page);

    if (cached) {
        return cached;
    }

    pageCache.set(scan, pages);

    const fromHead = parsedBody(page).links.flatMap((link) =>
        link.relation.split(" ").includes("alternate") && link.hreflang !== "" ? (alternateOf(link.hreflang, link.href, page.finalUrl) ?? []) : [],
    );
    const sitemap = sitemapAlternates(scan);
    const fromSitemap = [exactUrlKey(page.finalUrl), exactUrlKey(page.url)].flatMap((key) => (key === undefined ? [] : (sitemap.get(key) ?? [])));
    const seen = new Set<string>();
    const alternates = [...fromHead, ...fromSitemap]
        .filter((alternate) => {
            const id = `${alternate.code.toLowerCase()}|${alternate.key}`;

            if (seen.has(id)) {
                return false;
            }

            seen.add(id);

            return true;
        })
        .slice(0, MAX_ALTERNATES);

    pages.set(page, alternates);

    return alternates;
};

/** Text from the page for a message, without the backticks that would turn it into a code span and change the finding's anchor. */
const plain = (text: string): string => truncateQuote(text.replaceAll(BACKTICK, "'"));

const pathOf = (url: string): string => (URL.canParse(url) ? `${new URL(url).pathname}${new URL(url).search}` : url);

/** `/a, /b, /c …`: the first few pages, and an ellipsis when there are more. Plain text, so the finding keeps its anchor. */
const namedPages = (urls: string[]): string =>
    plain(
        `${urls
            .slice(0, MAX_NAMED)
            .map((url) => pathOf(url))
            .join(", ")}${urls.length > MAX_NAMED ? " …" : ""}`,
    );

export type { Alternate };
export { alternatesOf, isValidHreflang, isXDefault, languageOf, namedPages, plain };
