import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { jsonLdTypes, metaContent, parsedBody } from "@/lib/site-check/scan/html";
import { urlKey } from "@/lib/site-check/scan/scan";

/**
 * Tells an article from a page of the shop. A blog post about the right of withdrawal, or about the withdrawal button,
 * carries the words a link to the withdrawal function carries, but it is writing about the subject and is neither the
 * information nor the function. A link counts as leading to an article when its address has a path segment such as
 * `blog` or `ratgeber`, or when the page it leads to was read and is marked up as one (`og:type` article, or structured
 * data of an `Article`, `BlogPosting` or `NewsArticle`). A page that was not read can only be judged by its address.
 */

const ARTICLE_SEGMENT = /^(?:aktuelles|articles?|artikel|blog|blogs|insights|journal|magazin|magazine|news|posts?|ratgeber|wissen)$/;
const ARTICLE_TYPES = new Set(["Article", "BlogPosting", "NewsArticle", "TechArticle"]);

const hasArticlePath = (url: URL, ignored: readonly string[] = []): boolean =>
    url.pathname
        .toLowerCase()
        .split("/")
        .some((segment) => ARTICLE_SEGMENT.test(segment) && !ignored.includes(segment));

const hasArticleMarkup = (parsed: ParsedHtml, isOgTypeIgnored = false): boolean =>
    (!isOgTypeIgnored && metaContent(parsed, "og:type")?.trim().toLowerCase() === "article") || jsonLdTypes(parsed).some((type) => ARTICLE_TYPES.has(type));

interface ArticleOptions {
    /** Path segments that do not make an article in the caller's context: `artikel` is also what a German shop calls an item. */
    ignoredSegments?: readonly string[];
    /** A page's `og:type` of `article` does not make it one: shop systems set it on product pages as well. Only structured data of an article type does. */
    isOgTypeIgnored?: boolean;
}

const isArticlePage = (page: PageResponse, { ignoredSegments = [], isOgTypeIgnored = false }: ArticleOptions = {}): boolean => {
    const url = URL.canParse(page.finalUrl) ? new URL(page.finalUrl) : undefined;

    return (url !== undefined && hasArticlePath(url, ignoredSegments)) || hasArticleMarkup(parsedBody(page), isOgTypeIgnored);
};

/** The usual names of a shop's own pages about the withdrawal. A site system can mark every page as an article (`og:type`), these too. */
const OWN_PAGE = /\/(?:widerruf(?:s(?:belehrung|recht|formular))?|agb|refund-policy)\/?$/iu;

/** A test for an address that leads to an article: by its path, or by the markup of the page when the scan read it. */
const articleTargetTester = (scan: HttpScan): ((href: string, from: string) => boolean) => {
    const articles = new Set(
        scan.pages.flatMap((page) =>
            page.status === 200 && isArticlePage(page, { isOgTypeIgnored: OWN_PAGE.test(page.finalUrl) }) ? [urlKey(page.url), urlKey(page.finalUrl)] : [],
        ),
    );

    return (href, from) => {
        if (!URL.canParse(href, from)) {
            return false;
        }

        const target = new URL(href, from);

        return hasArticlePath(target) || articles.has(urlKey(target.href));
    };
};

export { isArticlePage };
export default articleTargetTester;
