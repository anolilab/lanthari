import type { HttpScan, IncompleteRequest, NotRunReason, PageResponse, PageRole } from "@/lib/site-check/http-types";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { isHtml, linkHref, parsedBody } from "@/lib/site-check/scan/html";
import type { MessageValues, RuleResult } from "@/lib/site-check/types";

/** What the page rules share: which pages count as content, what was tested, and how to report what was not. */

const WWW = /^www\./;

/** A page the rules judge. A page without a role (a hand-built scan) counts as content. */
const CONTENT_ROLES = new Set<PageRole | undefined>(["navigation", "pinned", "sample", "start", undefined]);

const isContentPage = (page: PageResponse): boolean => CONTENT_ROLES.has(page.role);

/**
 * The pages whose text was read: not the probes, robots.txt, the sitemap files, the status checks of sitemap addresses and the
 * user list, whose bodies are empty or not pages. A page without a role (a hand-built scan) counts as read.
 */
const READ_ROLES = new Set<PageRole | undefined>(["legal", "navigation", "pinned", "sample", "start", undefined]);

const isReadPage = (page: PageResponse): boolean => READ_ROLES.has(page.role);

/** The host without a leading `www.`, so the apex and the www variant count as one site. */
const hostWithoutWww = (hostname: string): string => hostname.toLowerCase().replace(WWW, "");

/** The site of a URL as `hostWithoutWww` names it, or an empty string when the text is not a URL. */
const hostWithoutWwwOfUrl = (url: string): string => (URL.canParse(url) ? hostWithoutWww(new URL(url).hostname) : "");

/** True when the URL belongs to the site, with or without `www.`. */
const isOnSite = (url: string, site: string): boolean => URL.canParse(url) && hostWithoutWwwOfUrl(url) === site;

const withoutTrailingSlashes = (path: string): string => {
    let end = path.length;

    while (end > 0 && path.charAt(end - 1) === "/") {
        end -= 1;
    }

    return path.slice(0, end);
};

/**
 * Query parameters that only choose the language a page is shown in. They are not part of a page's identity: `/p?locale=de` is the page
 * `/p`, so the page list, the legal-page reach and the duplicate rules count it once. The service mirrors this list in
 * `apps/service/lunora/lib/page-key.ts`; both test suites assert the same fixtures. A parameter of another name (`page`, `id`, `q`) selects
 * content and stays part of the identity.
 */
const LANGUAGE_PARAMETERS: ReadonlySet<string> = new Set(["hl", "l", "lang", "language", "locale"]);

/** A language tag as a language switch writes it (`de`, `en-GB`, `pt_BR`). A value that is not one (`l=123`) is not a language choice. */
const LANGUAGE_TAG = /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i;

/** The query without the language switches, the other parameters byte for byte as written; empty when nothing else is left. */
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

const keyOf = (url: string, isLanguageKept: boolean): string | undefined => {
    if (!URL.canParse(url)) {
        return undefined;
    }

    const parsed = new URL(url);
    const search = isLanguageKept || parsed.search === "" ? parsed.search : withoutLanguageParameters(parsed.search);

    return `${hostWithoutWww(parsed.hostname)}${withoutTrailingSlashes(parsed.pathname)}${search}`;
};

/**
 * A URL reduced to what identifies a page: host without `www.`, path without a trailing slash, query without the language switches
 * (`LANGUAGE_PARAMETERS`). No scheme, no hash.
 */
const urlKey = (url: string): string | undefined => keyOf(url, false);

/** Like `urlKey`, with the whole query: for the places where two language versions of a page are two pages (the `hreflang` annotations). */
const exactUrlKey = (url: string): string | undefined => keyOf(url, true);

/**
 * What identifies a page that was read: its `urlKey`, or the `urlKey` of its canonical address when that is on the same site and has the same path
 * (a query variant of the page itself that the site names the page, such as a language switch the list above does not know). A canonical
 * on another path or site says nothing about which page this is, so a site that points every page at its start page keeps its pages apart.
 */
const identityOf = (page: PageResponse): string | undefined => {
    const own = urlKey(page.finalUrl);
    const href = isHtml(page) ? (linkHref(parsedBody(page), "canonical") ?? "").trim() : "";

    if (own === undefined || href === "" || !URL.canParse(href, page.finalUrl)) {
        return own;
    }

    const target = new URL(href, page.finalUrl);
    const here = new URL(page.finalUrl);
    const isSamePath =
        hostWithoutWww(target.hostname) === hostWithoutWww(here.hostname) && withoutTrailingSlashes(target.pathname) === withoutTrailingSlashes(here.pathname);

    return isSamePath && ["http:", "https:"].includes(target.protocol) ? (urlKey(target.href) ?? own) : own;
};

/**
 * A page every check of the site reads (the start page, the navigation, the legal and pinned pages), unlike a sample page, which
 * changes from check to check. A verdict that must not change with the sample may rest on these pages only.
 */
const isFixedPage = (page: PageResponse): boolean => page.role !== "sample";

const incompleteFor = (scan: HttpScan, roles: PageRole[]): IncompleteRequest[] => {
    const wanted = new Set(roles);

    return (scan.incomplete ?? []).filter((entry) => wanted.has(entry.role));
};

const pagesWithRole = (scan: HttpScan, role: PageRole): PageResponse[] => scan.pages.filter((page) => page.role === role);

/** The start page: the page with that role, or the first content page of a scan without roles. A start page that was asked for and not read (a refusal, a challenge, a loop) is not stood in for by another page. */
const startPage = (scan: HttpScan): PageResponse | undefined =>
    scan.pages.find((page) => page.role === "start") ??
    (incompleteFor(scan, ["start"]).length > 0 ? undefined : scan.pages.find((page) => isContentPage(page)));

interface Coverage {
    /** Content pages that were read completely and are HTML with status 200. */
    complete: PageResponse[];
    /** Why some pages were not judged: the first incomplete reason, `truncated`, `malformed` or `start-page`. */
    reason: NotRunReason;
    /** The URLs of pages that were not judged. */
    untested: string[];
}

/** Keeps the first page of each address. Two navigation links that end on the same page are one page, not two. */
const withoutRepeats = (pages: PageResponse[]): PageResponse[] => {
    const seen = new Set<string>();

    return pages.filter((page) => {
        const key = identityOf(page) ?? page.finalUrl;

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    });
};

/**
 * Splits the content pages into those a rule may judge and those it must report as not tested: a request that did not
 * finish, a body cut at the size limit (what is missing from it is not proof of absence), a start page that did not
 * answer with HTML.
 */
const coverageCache = new WeakMap<HttpScan, Coverage>();

const coverage = (scan: HttpScan): Coverage => {
    const cached = coverageCache.get(scan);

    if (cached !== undefined) {
        return cached;
    }

    const result = coverageOf(scan);

    coverageCache.set(scan, result);

    return result;
};

const coverageOf = (scan: HttpScan): Coverage => {
    const answered = withoutRepeats(scan.pages.filter((page) => isContentPage(page) && page.status === 200 && isHtml(page)));
    const missed = incompleteFor(scan, ["navigation", "pinned", "start"]);
    const isTruncated = (page: PageResponse): boolean => page.truncated === true;
    const isMalformed = (page: PageResponse): boolean => !isTruncated(page) && parsedBody(page).isCut;
    const cut = answered.filter((page) => isTruncated(page) || isMalformed(page));
    // A sample page is an extra: one that was cut is left out of the judging, and does not turn every rule into "not tested".
    const cutRequired = cut.filter((page) => page.role !== "sample");
    const start = startPage(scan);
    const isStartMissing = missed.every((entry) => entry.role !== "start") && !(start?.status === 200 && isHtml(start));
    const untested = [
        ...missed.map((entry) => entry.url),
        ...cutRequired.map((page) => page.finalUrl),
        ...(isStartMissing ? [start?.finalUrl ?? scan.origin] : []),
    ];
    const reasons: (NotRunReason | undefined)[] = [
        missed[0]?.reason,
        cutRequired.some((page) => isTruncated(page)) ? "truncated" : undefined,
        cutRequired.some((page) => isMalformed(page)) ? "malformed" : undefined,
        isStartMissing ? "start-page" : undefined,
    ];

    const cutPages = new Set(cut);

    return {
        complete: answered.filter((page) => !cutPages.has(page)),
        reason: reasons.find((reason) => reason !== undefined) ?? "unknown",
        untested,
    };
};

const notTestedResult = (urls: string[], reason: NotRunReason): RuleResult => {
    return { state: "not-tested", values: { count: urls.length, reason, url: urls[0] ?? "" } };
};

/**
 * Runs one check over every complete content page and returns a `found` result for each set of values it returns, each
 * with the page it was found on. Pages that could not be judged turn into one `not-tested` result, so a clean list never
 * hides a gap.
 */
const checkPages = (scan: HttpScan, check: (page: PageResponse, parsed: ParsedHtml) => MessageValues | MessageValues[] | undefined): RuleResult[] => {
    const { complete, reason, untested } = coverage(scan);
    const results = complete.flatMap((page) =>
        [check(page, parsedBody(page)) ?? []].flat().map((values): RuleResult => {
            return { page: page.finalUrl, state: "found", values };
        }),
    );

    return untested.length > 0 ? [...results, notTestedResult(untested, reason)] : results;
};

/** A page read completely, with its parsed markup. */
interface JudgedPage {
    page: PageResponse;
    parsed: ParsedHtml;
}

/** One finding of a check across pages: its values, the page it is about and the pages it was compared with. */
interface AcrossResult {
    comparedWith?: string[] | undefined;
    /** Missing on a finding about the site as a whole. */
    page?: string | undefined;
    values: MessageValues;
}

/**
 * Like `checkPages`, for checks that compare pages with each other (duplicate titles) or look at the site as a whole.
 * `check` gets every complete content page at once and returns one entry for each finding. A finding that would be missing
 * from a check that did not read its page carries that page.
 */
const checkAcrossPages = (scan: HttpScan, check: (pages: JudgedPage[]) => AcrossResult[]): RuleResult[] => {
    const { complete, reason, untested } = coverage(scan);
    const results = check(
        complete.map((page) => {
            return { page, parsed: parsedBody(page) };
        }),
    ).map(({ comparedWith, page, values }): RuleResult => {
        return { ...(comparedWith !== undefined && { comparedWith }), ...(page !== undefined && { page }), state: "found", values };
    });

    return untested.length > 0 ? [...results, notTestedResult(untested, reason)] : results;
};

/** True when every content page was read completely and at least one page exists. For rules that report `ok`. */
const isFullyChecked = (scan: HttpScan): boolean => {
    const { complete, untested } = coverage(scan);

    return untested.length === 0 && complete.length > 0;
};

interface SitemapCoverage {
    /** True when at least one page URL was read from a sitemap file. */
    hasUrls: boolean;
    /** Sitemap requests that did not finish. */
    missed: IncompleteRequest[];
}

/** What the sitemap rules know about the sitemap: whether it was read and which requests are missing. */
const sitemapCoverage = (scan: HttpScan): SitemapCoverage => {
    return { hasUrls: (scan.sitemapUrls?.length ?? 0) > 0, missed: incompleteFor(scan, ["sitemap", "sitemap-url"]) };
};

/** The result a sitemap rule gives when it cannot judge: not tested when requests are missing, else not applicable. */
const sitemapGap = (scan: HttpScan): RuleResult | undefined => {
    const { hasUrls, missed } = sitemapCoverage(scan);

    if (missed.length > 0) {
        return notTestedResult(
            missed.map((entry) => entry.url),
            missed[0]?.reason ?? "unknown",
        );
    }

    return hasUrls ? undefined : { state: "not-applicable", values: { count: 0, reason: "no-sitemap", url: "" } };
};

export type { AcrossResult, Coverage, JudgedPage, SitemapCoverage };
export {
    checkAcrossPages,
    checkPages,
    coverage,
    hostWithoutWww,
    hostWithoutWwwOfUrl,
    incompleteFor,
    isContentPage,
    isFixedPage,
    isFullyChecked,
    isOnSite,
    isReadPage,
    notTestedResult,
    pagesWithRole,
    sitemapCoverage,
    sitemapGap,
    startPage,
    urlKey,
    exactUrlKey,
    identityOf,
};
