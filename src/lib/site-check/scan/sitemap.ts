import { robotsDirectives } from "@/lib/site-check/discover/robots";
import type { PageResponse } from "@/lib/site-check/http-types";
import { attributesOf, decodeEntities, parsedBody } from "@/lib/site-check/scan/html";
import { hostWithoutWww, hostWithoutWwwOfUrl, urlKey } from "@/lib/site-check/scan/scan";

/** Pure readers for robots.txt, sitemap files and the start page's navigation. */

const LOC = /<loc>(?:<!\[CDATA\[)?([^<\]]*)(?:\]\]>)?<\/loc>/gi;
const SITEMAP_INDEX = /<sitemapindex[\s>]/i;
const URL_SET = /<urlset[\s>]/i;
const NOT_A_PAGE = /\.(?:avif|css|gif|ico|jpe?g|js|json|pdf|png|svg|txt|webp|xml|zip)$/i;
const ROBOTS_DIRECTIVES = new Set(["allow", "disallow", "sitemap", "user-agent"]);

/** The sitemap URLs a robots.txt names, in order, without duplicates. */
const robotsSitemaps = (robots: string): string[] => [
    ...new Set(
        robotsDirectives(robots)
            .filter(([name, value]) => name === "sitemap" && value !== "")
            .map(([, value]) => value),
    ),
];

interface SitemapFile {
    /** `index` lists other sitemap files, `urlset` lists pages. */
    kind: "index" | "urlset";
    locs: string[];
}

/** The `&lt;loc>` entries of a sitemap file. A file that is neither an index nor a URL set has none. */
const parseSitemap = (xml: string): SitemapFile => {
    const kind = SITEMAP_INDEX.test(xml) ? "index" : "urlset";
    const isFile = kind === "index" || URL_SET.test(xml);
    const found = isFile ? Array.from(xml.matchAll(LOC), (match) => decodeEntities(match[1] ?? "").trim()) : [];
    const locs = found.filter((loc) => loc !== "");

    return { kind, locs };
};

interface SitemapEntry {
    /** When the entry says the address last changed, as written, when it looks like a date. */
    lastmod?: string | undefined;
    loc: string;
}

/** The most entries one file yields: the sitemap standard allows 50,000 in a file. */
const MAX_FILE_ENTRIES = 50_000;
const ENTRY_LOC = /<loc>(?:<!\[CDATA\[)?([^<\]]*)(?:\]\]>)?<\/loc>/i;
const ENTRY_LASTMOD = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i;
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.+Z-]{1,30})?$/i;

/**
 * The text of each `<name>…</name>` block, found by looking for the next closing tag after each opening one, so a file with many
 * opening tags and no closing ones costs one pass and not one pass for each tag. Without a closing tag the rest is left out.
 */
const blocksOf = (xml: string, name: string): string[] => {
    const lower = xml.toLowerCase();
    const open = `<${name}`;
    const close = `</${name}>`;
    const blocks: string[] = [];
    let from = 0;

    while (blocks.length < MAX_FILE_ENTRIES) {
        const start = lower.indexOf(open, from);

        if (start === -1) {
            break;
        }

        // `<url` also starts `<urlset`: the name must be followed by a space, a line break or the end of the tag.
        const next = lower.charAt(start + open.length);

        if (next !== ">" && next.trim() !== "") {
            from = start + 1;
            continue;
        }

        const end = lower.indexOf(close, start);

        if (end === -1) {
            break;
        }

        blocks.push(xml.slice(start, end + close.length));

        from = end + close.length;
    }

    return blocks;
};

/** The entries of a sitemap file with their `lastmod`. A file written without `<url>` blocks gives its `<loc>` values alone. */
const parseSitemapEntries = (xml: string): { entries: SitemapEntry[]; kind: SitemapFile["kind"] } => {
    const { kind, locs } = parseSitemap(xml);
    const blocks = blocksOf(xml, kind === "index" ? "sitemap" : "url");
    const entries = blocks.flatMap((block): SitemapEntry[] => {
        const loc = decodeEntities(ENTRY_LOC.exec(block)?.[1] ?? "").trim();
        const lastmod = ENTRY_LASTMOD.exec(block)?.[1];

        return loc === "" ? [] : [{ lastmod: lastmod !== undefined && DATE_LIKE.test(lastmod) ? lastmod : undefined, loc }];
    });

    return {
        entries:
            entries.length > 0
                ? entries
                : locs.map((loc) => {
                      return { loc };
                  }),
        kind,
    };
};

const XHTML_LINK = /<xhtml:link\b([^>]*)>/gi;
const MAX_ALTERNATES = 200;

interface SitemapAlternate {
    /** The `hreflang` value as written. */
    code: string;
    href: string;
}

/**
 * The `xhtml:link rel="alternate" hreflang` entries of a sitemap file, for each address it lists. An entry without
 * alternates is left out; one address keeps at most `MAX_ALTERNATES`.
 */
const parseSitemapAlternates = (xml: string): { alternates: SitemapAlternate[]; loc: string }[] =>
    blocksOf(xml, "url").flatMap((block) => {
        const loc = decodeEntities(ENTRY_LOC.exec(block)?.[1] ?? "").trim();
        const alternates: SitemapAlternate[] = [];

        for (const [, attributesText = ""] of block.matchAll(XHTML_LINK)) {
            const attributes = attributesOf(attributesText);

            if (
                (attributes.rel ?? "").toLowerCase() === "alternate" &&
                attributes.hreflang !== undefined &&
                attributes.href !== undefined &&
                alternates.length < MAX_ALTERNATES
            ) {
                alternates.push({ code: attributes.hreflang.trim(), href: attributes.href.trim() });
            }
        }

        return loc === "" || alternates.length === 0 ? [] : [{ alternates, loc }];
    });

/** True when a robots.txt answer looks like one: it has a known directive and is not an HTML page. */
const isRobotsTxt = (page: PageResponse): boolean =>
    page.status === 200 && !page.body.trimStart().startsWith("<") && robotsDirectives(page.body).some(([name]) => ROBOTS_DIRECTIVES.has(name));

/** A link as an absolute URL without fragment, or undefined when it does not lead to a page on `site`. */
const pageUrl = (href: string, base: string, site: string): URL | undefined => {
    if (href === "" || href.startsWith("#") || !URL.canParse(href, base)) {
        return undefined;
    }

    const url = new URL(href, base);

    url.hash = "";

    const isWeb = url.protocol === "https:" || url.protocol === "http:";

    return isWeb && hostWithoutWww(url.hostname) === site && !NOT_A_PAGE.test(url.pathname) ? url : undefined;
};

/**
 * The same-site pages linked from the start page's navigation: links inside `&lt;nav>`, or inside `&lt;header>` when the page
 * has no `&lt;nav>`. Fragments, mail and phone links, files and the start page itself are left out.
 */
const navigationLinks = (start: PageResponse, limit: number): string[] => {
    const { anchors } = parsedBody(start);
    const inNav = anchors.filter((anchor) => anchor.isInNav);
    const candidates = inNav.length > 0 ? inNav : anchors.filter((anchor) => anchor.isInHeader);
    const base = start.finalUrl;
    const site = hostWithoutWwwOfUrl(base);
    const seen = new Set([urlKey(base)]);
    const links: string[] = [];

    for (const { href } of candidates) {
        const url = pageUrl(href, base, site);
        const key = url ? urlKey(url.href) : undefined;

        if (url && !seen.has(key)) {
            seen.add(key);
            links.push(url.href);
        }
    }

    return links.slice(0, limit);
};

export type { SitemapAlternate, SitemapEntry, SitemapFile };
export { isRobotsTxt, navigationLinks, NOT_A_PAGE, pageUrl, parseSitemap, parseSitemapAlternates, parseSitemapEntries, robotsSitemaps };
