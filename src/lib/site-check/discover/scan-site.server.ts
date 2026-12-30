import registrableDomain from "@/lib/public-url/domain";
import { finalizeInventory, inventoryFromSitemap, readPages } from "@/lib/site-check/discover/inventory";
import {
    FREE_CHECK_PAGES,
    MAX_FREE_SITEMAP_FILES,
    MAX_FREE_SITEMAP_URLS,
    MAX_LEGAL_PAGES,
    MAX_NAVIGATION_PAGES,
    MAX_PINNED_PAGES,
    MAX_SAMPLE_PAGES,
    MAX_SITEMAP_DEPTH,
    MAX_SITEMAP_FILES,
    MAX_SITEMAP_URLS,
    MAX_STATUS_CHECKS,
} from "@/lib/site-check/discover/limits";
import { followLinks } from "@/lib/site-check/discover/links";
import { isAllowedUrl, isEverythingAllowed, isNothingAllowed, robotsAllows } from "@/lib/site-check/discover/robots";
import { sampleOf } from "@/lib/site-check/discover/sample";
import type { RobotsBook } from "@/lib/site-check/discover/robots-gate.server";
import { createRobotsBook, isUnanswered, landStartPage } from "@/lib/site-check/discover/robots-gate.server";
import { sectionOf } from "@/lib/site-check/discover/sections";
import type { SitemapLimits } from "@/lib/site-check/discover/sitemaps";
import { discoverSitemaps } from "@/lib/site-check/discover/sitemaps";
import readSitemapFile from "@/lib/site-check/discover/sitemaps.server";
import type { Fetcher, FetchOptions, Outcome, RequestInit } from "@/lib/site-check/fetch.server";
import { createFetcher, FETCH_LIMITS, USER_AGENT } from "@/lib/site-check/fetch.server";
import type {
    HttpScan,
    IncompleteRequest,
    Inventory,
    InventoryEntry,
    LegalPageOverrides,
    PageResponse,
    PageRole,
    RobotsBlock,
    ScanRobots,
} from "@/lib/site-check/http-types";
import type { LegalPageKind } from "@/lib/site-check/legal/pages";
import { findLegalPages, isLegalPageAddress, LEGAL_OVERRIDE_KINDS } from "@/lib/site-check/legal/pages";
import { isWordPressSite } from "@/lib/site-check/rules/technical/wordpress";
import { declaresIcon } from "@/lib/site-check/scan/icon";
import { hostWithoutWww, isOnSite, urlKey } from "@/lib/site-check/scan/scan";
import { isRobotsTxt, navigationLinks, robotsSitemaps } from "@/lib/site-check/scan/sitemap";

/**
 * Loads the pages the search and technical rules judge: the start page, robots.txt, the sitemap files, the navigation, the
 * legal and pinned pages and a sample, over the fetcher of `fetch.server.ts`, which holds the transport and its limits.
 *
 * Which pages a scan reads beyond the start page is up to its profile. With a `sample` it finds the site's page list (the
 * sitemap files, or the links of the pages it reads when there is no usable sitemap, `discover/`), reads one page of each
 * section and then the pages the caller asked for, up to the budget. Pages it did not get to before the deadline are
 * listed as not reached, not as failed requests.
 */

/** Answers to HEAD that mean the server does not support it, not that the page is gone. */
const HEAD_UNSUPPORTED = new Set([400, 403, 405, 501]);

const originOf = (input: string): string => (URL.canParse(input) ? new URL(input).origin : input);

/** The other host variant to probe for the redirect check: `www.` added to an apex host, or removed from a `www.` host. */
const hostVariant = (hostname: string): string | undefined => {
    const domain = registrableDomain(hostname);

    if (hostname === domain) {
        return `www.${hostname}`;
    }

    return hostname === `www.${domain}` ? domain : undefined;
};

/**
 * The addresses of the legal pages the start page links to and the scan does not hold yet, with an owner-named page
 * first and in place of the link's page of the same kind. The cap counts the start page, so at most five legal pages
 * are read; the finder lists them in the order imprint, privacy, terms, withdrawal, shipping, accessibility, so the
 * accessibility statement is the first to be left out. A profile may name the kinds to read, and then only those
 * count toward the cap.
 */
const legalPagesToLoad = (
    start: PageResponse,
    known: ReadonlySet<string | undefined>,
    kinds: ReadonlySet<LegalPageKind> | undefined,
    overrides: LegalPageOverrides,
): string[] => {
    const seen = new Set(known);
    const overridden = new Set<LegalPageKind>(LEGAL_OVERRIDE_KINDS.filter((kind) => overrides[kind] !== undefined));
    const discovered = findLegalPages({ origin: new URL(start.finalUrl).origin, pages: [start] })
        .filter((entry) => (kinds === undefined || kinds.has(entry.kind)) && !overridden.has(entry.kind))
        .map((entry) => entry.url);
    const addresses = [...Object.values(overrides).filter((url): url is string => url !== undefined), ...discovered];
    const urls: string[] = [];

    for (const url of addresses) {
        const key = urlKey(url);

        if (key === undefined || seen.has(key)) {
            continue;
        }

        seen.add(key);
        urls.push(url);

        if (urls.length >= MAX_LEGAL_PAGES - 1) {
            break;
        }
    }

    return urls;
};

/**
 * The pinned paths as addresses on the origin the start page ended on, without the pages already read, at most
 * `MAX_PINNED_PAGES`. A path that resolves to another origin is dropped: a pin never widens the scan beyond the site.
 */
const pinnedPagesToLoad = (origin: string, paths: ReadonlyArray<string>, known: ReadonlySet<string | undefined>): string[] => {
    const seen = new Set(known);

    return paths
        .filter((path) => path.startsWith("/") && !path.startsWith("//") && URL.canParse(path, origin))
        .map((path) => new URL(path, origin).href)
        .filter((url) => {
            const key = urlKey(url);
            const isNew = new URL(url).origin === origin && !seen.has(key);

            seen.add(key);

            return isNew;
        })
        .slice(0, MAX_PINNED_PAGES);
};

/** The status of a page without its body: HEAD first, GET when the server does not support HEAD or HEAD fails. */
const checkStatus = async (fetcher: Fetcher, url: string): Promise<Outcome> => {
    const head = await fetcher.get(url, "sitemap-url", { method: "HEAD", statusOnly: true });
    const isUnsupported = "page" in head ? HEAD_UNSUPPORTED.has(head.page.status) : head.incomplete.reason === "error";

    return isUnsupported ? fetcher.get(url, "sitemap-url", { statusOnly: true }) : head;
};

/** An address no site has, a fixed one so the findings about it keep their key from check to check. A site answering it with a page is a soft 404. */
const NOT_FOUND_PATH = "/pruefung-seite-nicht-vorhanden";

/**
 * The requests for the favicon (only when the start page names no icon) and for an address that does not exist, on the host the start page ended on. With a test
 * (a check that follows robots.txt), an address that the host's robots.txt closes is not asked for and is recorded as not read.
 */
const siteProbes = (
    state: ScanState,
    landedOrigin: string,
    start: PageResponse,
    isPathAllowed?: (pathWithQuery: string) => boolean,
): Promise<PageResponse | undefined>[] =>
    [...(declaresIcon(start) ? [] : [[`${landedOrigin}/favicon.ico`, "favicon"] as const]), [`${landedOrigin}${NOT_FOUND_PATH}`, "not-found"] as const].map(
        async ([url, role]) => {
            if (isPathAllowed === undefined || isAllowedUrl(isPathAllowed, url)) {
                return state.load(url, role);
            }

            noteNotRead(state, url, role);

            return undefined;
        },
    );

/** The addresses the redirect check probes: plain HTTP for an HTTPS site, and the other host variant (with or without `www.`). */
const hostProbes = (origin: string, host: string, variant: string | undefined): string[] => [
    ...(origin.startsWith("https:") ? [`http://${host}/`] : []),
    ...(variant === undefined ? [] : [`${new URL(origin).protocol}//${variant}/`]),
];

/**
 * How a scan chooses pages from the site's page list. Without it a scan reads the start page, the navigation, the legal and
 * pinned pages and a status sample of the sitemap, and keeps the page list it found.
 */
interface SampleProfile {
    /**
     * Pages to read from the page list besides the ones every check reads (the start page, the navigation, the legal and pinned
     * pages), which do not count against it. At most `MAX_SAMPLE_PAGES`, and a check never reads more than that in all.
     */
    budget: number;
    /** Only one page of each section, largest section first, and no rotation. For a step that wants a page of each kind and nothing more. */
    onlySections?: boolean | undefined;
    /** Addresses to read after the section pages, in order: the pages never checked, then the ones checked longest ago. */
    rotation?: ReadonlyArray<string> | undefined;
}

/** What a scan reads besides the start page, robots.txt, the sitemap files and the navigation. Built once per scan. */
interface ScanProfile {
    /** Probe plain HTTP and the other host variant, for the redirect check. */
    hostProbes: boolean;
    /** The legal page kinds to read; all of them when undefined. */
    legalKinds: ReadonlySet<LegalPageKind> | undefined;
    /** Addresses the owner named for the imprint or the privacy policy; they are read as that page and replace the page a link chose. */
    legalPageUrls?: LegalPageOverrides | undefined;
    /** Paths on the site its owner asked to have checked every time (with query, no host). */
    pinned?: ReadonlyArray<string> | undefined;
    /**
     * Follow the site's robots.txt on every page, the start page, the navigation, the legal and the pinned pages included, as the one-off free check does (it needs
     * no proof of the domain). A start page the file closes, or a file that cannot be read, is not read at all; any other page it closes is not read and is
     * recorded as not read (`notReached`), never as missing. A scan without it reads those pages whatever the file says, as a check of a verified domain does.
     */
    respectRobots?: true | undefined;
    /** Choose pages from the site's page list. */
    sample?: SampleProfile | undefined;
    /** Ask for `/favicon.ico` (when the start page names no icon) and for an address that does not exist, for the favicon and not-found rules. */
    siteProbes: boolean;
    /** How many sitemap URLs are asked for their status only. */
    sitemapStatusChecks: number;
    /** Read the public user list of a WordPress site. */
    wordpressUsers: boolean;
}

/** Everything the rules read. The default of `scanSite`. */
const FULL_SCAN: ScanProfile = { hostProbes: true, legalKinds: undefined, siteProbes: true, sitemapStatusChecks: MAX_STATUS_CHECKS, wordpressUsers: true };

/** The sample budget of a profile, between 0 and the most any plan reads. */
const budgetOf = (sample: SampleProfile | undefined): number => (sample === undefined ? 0 : Math.min(MAX_SAMPLE_PAGES, Math.max(0, Math.floor(sample.budget))));

/**
 * What a profile means for how much of the site a scan reads, worked out once at the start of the scan and passed down. A check
 * that reads more than the free check does (a budget above `FREE_CHECK_PAGES`) reads the whole site's sitemaps, tries a second
 * default sitemap and spreads its status checks over the sections; the free check and a caller without a budget read the first
 * few sitemap files and the first addresses of the list, as they always did.
 */
interface ScanPolicy {
    /** The pages to read from the page list besides the ones every check reads, between 0 and the most any plan reads. */
    budget: number;
    /** The paths of the sitemaps to try on the host the start page ended on, when robots.txt names none. */
    defaultSitemaps: ReadonlyArray<string>;
    sitemapLimits: SitemapLimits;
    /** Ask for the status of addresses spread over the sections, not the first ones of the list. */
    spreadStatusChecks: boolean;
}

const policyOf = ({ sample }: ScanProfile): ScanPolicy => {
    const budget = budgetOf(sample);

    if (budget > FREE_CHECK_PAGES) {
        return {
            budget,
            defaultSitemaps: ["/sitemap.xml", "/sitemap_index.xml"],
            sitemapLimits: { depth: MAX_SITEMAP_DEPTH, files: MAX_SITEMAP_FILES, urls: MAX_SITEMAP_URLS, wave: FETCH_LIMITS.concurrency },
            spreadStatusChecks: true,
        };
    }

    return {
        budget,
        defaultSitemaps: ["/sitemap.xml"],
        sitemapLimits: { depth: MAX_SITEMAP_DEPTH, files: MAX_FREE_SITEMAP_FILES, urls: MAX_FREE_SITEMAP_URLS, wave: FETCH_LIMITS.concurrency },
        spreadStatusChecks: false,
    };
};

/** The rotation as the scan may use it: addresses on the site that robots.txt allows, each once, no more than any plan reads. */
const usableRotation = (rotation: ReadonlyArray<string>, site: string, isPathAllowed: (pathWithQuery: string) => boolean): string[] => {
    const seen = new Set<string | undefined>();

    return rotation
        .filter((url) => {
            const key = urlKey(url);
            const isNew = !seen.has(key);

            seen.add(key);

            return isNew && isOnSite(url, site) && isAllowedUrl(isPathAllowed, url);
        })
        .slice(0, MAX_SAMPLE_PAGES);
};

/** The sections the pages read belong to, as the page list names them (a page the list does not hold counts by its address alone). */
const sectionsOfPages = (pages: ReadonlyArray<PageResponse>, entries: ReadonlyArray<InventoryEntry>): Set<string> => {
    const sectionByKey = new Map(entries.map((entry) => [urlKey(entry.url), entry.section]));

    return new Set(readPages(pages).map((page) => sectionByKey.get(urlKey(page.url)) ?? sectionByKey.get(urlKey(page.finalUrl)) ?? sectionOf(page.finalUrl)));
};

const keysOfPages = (pages: ReadonlyArray<PageResponse>): Set<string | undefined> =>
    new Set(readPages(pages).flatMap((page) => [urlKey(page.url), urlKey(page.finalUrl)]));

/** What a scan collects as it goes: the pages, the requests that did not finish and the sample pages it did not reach. */
interface ScanState {
    fetcher: Fetcher;
    incomplete: IncompleteRequest[];
    /** The addresses of the legal pages the start page links to, as `urlKey` has them: a closed one is a legal page that was not read, whichever list it was chosen from. Filled once the start page is read. */
    legalKeys: Set<string | undefined>;
    load: (url: string, role: PageRole, init?: RequestInit) => Promise<PageResponse | undefined>;
    notReached: string[];
    pages: PageResponse[];
    /** Reads pages of the sample, together, and records the answers in the order asked. They follow no redirect that leaves the site. */
    readSample: (urls: string[], site: string) => Promise<(PageResponse | undefined)[]>;
    record: (outcome: Outcome) => PageResponse | undefined;
    /** Set when the start page answered the gate and then redirected to an address the robots.txt of its host closes (`disallowed`) or cannot be read (`unreadable`): the start page was not read, and the site's file is the reason. */
    robotsBlocked?: RobotsBlock | undefined;
}

/**
 * With a book of robots.txt files (a check that follows them), every redirect of a page that is not the start page is held to the file of the host it leads to: an address that
 * file closes is not asked for, and the page is recorded as not read.
 */
const createScanState = (fetcher: Fetcher, book?: RobotsBook): ScanState => {
    const pages: PageResponse[] = [];
    const incomplete: IncompleteRequest[] = [];
    const record = (outcome: Outcome): PageResponse | undefined => {
        if ("page" in outcome) {
            pages.push(outcome.page);

            return outcome.page;
        }

        incomplete.push(outcome.incomplete);

        return undefined;
    };

    const state: ScanState = {
        fetcher,
        incomplete,
        legalKeys: new Set(),
        load: async (url, role, init) => {
            if (book === undefined || role === "robots") {
                return record(await fetcher.get(url, role, init));
            }

            // The start page too: the gate saw it answer, and a redirect it takes now, to a path the file closes, is not followed.
            const closed: { target?: string } = {};
            const outcome = await fetcher.get(url, role, {
                ...init,
                isRedirectAllowed:
                    role === "start"
                        ? async (target) => {
                              const isAllowed = await book.allows(target);

                              if (!isAllowed) {
                                  closed.target = target;
                              }

                              return isAllowed;
                          }
                        : book.allows,
            });

            // Told apart from a start page that did not answer: the site's file keeps the check out of where the page leads, which the service answers as the refusal it gives a closed start page.
            if (
                role === "start" &&
                "incomplete" in outcome &&
                outcome.incomplete.reason === "page-not-read" &&
                closed.target !== undefined &&
                /^https?:/.test(closed.target)
            ) {
                const landed = await book.of(new URL(closed.target).origin);

                // A host that is not there, one the check may not ask, and a file the check's own deadline cut off, are a start page that did not answer, not a refusal of the site.
                if (!isUnanswered(landed)) {
                    state.robotsBlocked = landed.isUnreadable ? "unreadable" : "disallowed";
                }
            }

            if (role !== "start" && "incomplete" in outcome && outcome.incomplete.reason === "page-not-read") {
                noteNotRead(state, url, role, state.legalKeys.has(urlKey(url)));

                return undefined;
            }

            return record(outcome);
        },
        notReached: [],
        pages,
        // A page that did not answer is not an incomplete request of the rules' pages (a sample page is an extra), and one the deadline kept from starting is not an error at all.
        readSample: async (urls, site) => {
            const outcomes = await Promise.all(
                urls.map(async (url) => fetcher.get(url, "sample", { site, ...(book !== undefined && { isRedirectAllowed: book.allows }) })),
            );

            return outcomes.map((outcome) => {
                if ("page" in outcome) {
                    pages.push(outcome.page);

                    return outcome.page;
                }

                // A sample page that a redirect led to a closed address was not read, and is listed as not reached with the others.
                if (outcome.incomplete.reason !== "deadline" && outcome.incomplete.reason !== "page-not-read") {
                    incomplete.push(outcome.incomplete);
                }

                return undefined;
            });
        },
        record,
    };

    return state;
};

/** What the first reads of a scan found: the start page, the robots rules, the sitemap's addresses and the pages the scan reads whatever its sample. */
interface FirstReads {
    discovered: Awaited<ReturnType<typeof discoverSitemaps>>;
    /** True when the site's own robots.txt could not be taken as given, or the start page is on another site: nothing is sampled and no sitemap is read. */
    isClosed: boolean;
    isPathAllowed: (pathWithQuery: string) => boolean;
    legalPageOverrides: LegalPageOverrides;
    robots: ScanRobots;
    site: string;
    start: PageResponse | undefined;
}

/** Named legal page addresses resolved on the site the start page landed on; values on another host, with credentials or too long are dropped before any request. */
const resolveLegalOverrides = (origin: string, site: string, overrides: LegalPageOverrides | undefined): LegalPageOverrides => {
    const resolved: LegalPageOverrides = {};

    if (overrides === undefined) {
        return resolved;
    }

    const landed = new URL(origin);

    for (const kind of LEGAL_OVERRIDE_KINDS) {
        const raw = overrides[kind];

        if (typeof raw !== "string") {
            continue;
        }

        const text = raw.trim();

        if (!isLegalPageAddress(text) || !URL.canParse(text, origin)) {
            continue;
        }

        const url = new URL(text, origin);

        if (
            (url.protocol !== "http:" && url.protocol !== "https:") ||
            url.username !== "" ||
            url.password !== "" ||
            url.port !== landed.port ||
            !isOnSite(url.href, site)
        ) {
            continue;
        }

        url.hash = "";
        resolved[kind] = url.href;
    }

    return resolved;
};

/** The pages chosen from the start page, before the robots.txt of their host is applied. */
interface ChosenPages {
    legal: string[];
    navigation: string[];
    pinned: string[];
    wordpress: boolean;
}

interface PagesFromStart extends ChosenPages {
    legalOverrides: LegalPageOverrides;
}

/** The pages a scan reads besides the sample, chosen from the start page: the navigation, the legal pages, the pinned pages, and the user list of a WordPress site. */
const pagesFromStart = (origin: string, start: PageResponse | undefined, profile: ScanProfile): PagesFromStart => {
    const isLoaded = start?.status === 200;
    const landedOrigin = start ? new URL(start.finalUrl).origin : origin;
    const site = hostWithoutWww(start ? new URL(start.finalUrl).hostname : new URL(origin).hostname);
    const navigation = isLoaded ? navigationLinks(start, MAX_NAVIGATION_PAGES) : [];
    const legalOverrides = isLoaded ? resolveLegalOverrides(landedOrigin, site, profile.legalPageUrls) : {};
    const known = new Set([...(start ? [start.finalUrl] : []), ...navigation].map((url) => urlKey(url)));
    const legal = isLoaded ? legalPagesToLoad(start, known, profile.legalKinds, legalOverrides) : [];
    const pinned = pinnedPagesToLoad(
        landedOrigin,
        profile.pinned ?? [],
        new Set([...(start ? [start.finalUrl] : []), ...navigation, ...legal].map((url) => urlKey(url))),
    );

    return { legal, legalOverrides, navigation, pinned, wordpress: profile.wordpressUsers && isLoaded && isWordPressSite({ origin, pages: [start] }) };
};

/** What robots.txt says about a robots answer, by RFC 9309 (2.3.1): a server error or no answer closes the site, any other answer without rules opens it. */
const isRobotsUnavailable = (robots: PageResponse | undefined): boolean => robots === undefined || robots.status >= 500;

/**
 * The robots.txt of the site the start page landed on. It is the one already read when the start page stayed on the origin that
 * was asked for; after a redirect to the other host variant it is read again from there, because the rules of one host do not
 * bind another.
 */
const robotsOfLandedSite = async (
    state: ScanState,
    requested: PageResponse | undefined,
    landedOrigin: string,
    origin: string,
    isStrict: boolean,
): Promise<PageResponse | undefined> => {
    if (landedOrigin === origin) {
        return requested;
    }

    const outcome = await state.fetcher.get(
        `${landedOrigin}/robots.txt`,
        "robots",
        isStrict ? { isPublicFile: true } : { site: hostWithoutWww(new URL(landedOrigin).hostname) },
    );

    // Recorded, so the rules that report on robots.txt read the file of the site the start page landed on.
    return state.record(outcome);
};

interface RobotsPolicy {
    /** The start page landed on another site, or robots.txt could not be read: no sitemap and no sample. */
    isClosed: boolean;
    isOtherSite: boolean;
    isPathAllowed: (pathWithQuery: string) => boolean;
    /** The site's robots.txt answered with a server error or not at all. */
    isUnreadable: boolean;
    /** The sitemap files robots.txt names. */
    named: string[];
    /** The decision as the scan result carries it, for the link check. */
    robots: ScanRobots;
}

/** What the robots.txt of the site the start page landed on allows the check, and the sitemaps it names. */
const robotsPolicy = async (
    state: ScanState,
    from: { host: string; landedOrigin: string; origin: string; requested: PageResponse | undefined; site: string; start: PageResponse | undefined },
    book?: RobotsBook,
): Promise<RobotsPolicy> => {
    // A start page that landed on another site: its sitemap and pages are that site's, not the one asked for, and robots.txt of this one does not speak for it.
    // Or the start page was not followed there at all: an address that leads to another site is not read (`other-site` in the fetcher).
    const isOtherSite =
        (from.start !== undefined && from.site !== hostWithoutWww(from.host)) ||
        state.incomplete.some((entry) => entry.role === "start" && entry.reason === "other-site");

    if (isOtherSite) {
        return { isClosed: true, isOtherSite, isPathAllowed: isNothingAllowed, isUnreadable: false, named: [], robots: { kind: "other-site" } };
    }

    const robots = await robotsOfLandedSite(state, from.requested, from.landedOrigin, from.origin, book !== undefined);

    // A check that follows robots.txt holds to the answer its gate got from the file of this host, with every rule counted: the file read again for the rules' sake may answer differently, and the verdict does not change with it.
    if (book !== undefined) {
        const decided = await book.of(from.landedOrigin);

        return {
            isClosed: decided.isUnreadable,
            isOtherSite,
            isPathAllowed: decided.isPathAllowed,
            isUnreadable: decided.isUnreadable,
            named: decided.body === undefined ? [] : robotsSitemaps(decided.body),
            robots: decided.isUnreadable ? { kind: "closed" } : decided.body === undefined ? { kind: "open" } : { body: decided.body, kind: "rules" },
        };
    }

    const isUnreadable = isRobotsUnavailable(robots);

    if (isUnreadable || robots === undefined || !isRobotsTxt(robots)) {
        return {
            isClosed: isUnreadable,
            isOtherSite,
            isPathAllowed: isUnreadable ? isNothingAllowed : isEverythingAllowed,
            isUnreadable,
            named: [],
            robots: { kind: isUnreadable ? "closed" : "open" },
        };
    }

    return {
        isClosed: false,
        isOtherSite,
        isPathAllowed: robotsAllows(robots.body, USER_AGENT),
        isUnreadable,
        named: robotsSitemaps(robots.body),
        robots: { body: robots.body, kind: "rules" },
    };
};

/** Records a page a check that follows robots.txt did not ask for: the site's robots.txt closes it, so it is not read, and it is not missing. */
const noteNotRead = (state: ScanState, url: string, role: PageRole, isLegalPage = false): void => {
    state.notReached.push(url);

    // The legal pages are found by their links and judged by what the scan holds of them: without the reason a page not asked for would look like a page that is not there,
    // whether the scan would have read it as a legal page or as a link of the navigation. The probes and the user list of a WordPress site say it the same way. The other navigation pages and the pinned pages
    // are only left out of what the rules judge: a reason would turn every rule that reads those pages into "not tested".
    if (isLegalPage || role === "legal" || role === "favicon" || role === "not-found" || role === "probe" || role === "wordpress-users") {
        state.incomplete.push({ reason: "page-not-read", role: isLegalPage ? "legal" : role, url });
    }
};

/**
 * Reads a probe of another scheme or host, unless the robots.txt of that address's own host closes it, in which case it is recorded as not read. A host that is not there, one the check may not
 * ask and a file the check's deadline cut off say nothing of the site's wishes: the probe is read as it is without the flag and fails as it does there, which is "no variant", not a closed page.
 */
const loadProbe = async (state: ScanState, book: RobotsBook, url: string): Promise<PageResponse | undefined> => {
    // An address that is no URL (`www.` before an IP address) has no host to ask: it fails in the request as it does without the flag.
    if (!URL.canParse(url)) {
        return state.load(url, "probe");
    }

    const robots = await book.of(new URL(url).origin);

    if (isUnanswered(robots) || isAllowedUrl(robots.isPathAllowed, url)) {
        return state.load(url, "probe");
    }

    noteNotRead(state, url, "probe");

    return undefined;
};

/**
 * The pages chosen from the start page without those the robots.txt of their own host closes (a check that follows it): each is recorded as not read. The user list of a WordPress
 * site is asked for on the host the check was started on, so the file of that host decides it.
 */
const closedPagesLeftOut = async (state: ScanState, book: RobotsBook, chosen: ChosenPages, origin: string): Promise<ChosenPages> => {
    const open = async (urls: string[], role: PageRole): Promise<string[]> => {
        const verdicts = await Promise.all(urls.map(async (url) => book.allows(url)));

        return urls.filter((url, index) => {
            if (verdicts[index] === true) {
                return true;
            }

            noteNotRead(state, url, role, state.legalKeys.has(urlKey(url)));

            return false;
        });
    };
    const users = `${origin}/wp-json/wp/v2/users`;
    const isUsersOpen = chosen.wordpress && (await book.allows(users));

    if (chosen.wordpress && !isUsersOpen) {
        noteNotRead(state, users, "wordpress-users");
    }

    return {
        legal: await open(chosen.legal, "legal"),
        navigation: await open(chosen.navigation, "navigation"),
        pinned: await open(chosen.pinned, "pinned"),
        wordpress: isUsersOpen,
    };
};

/** The start page and robots.txt, then the sitemap files, the navigation, the legal and pinned pages and the user list, all together. */
const readFirstPages = async (
    state: ScanState,
    origin: string,
    profile: ScanProfile,
    policy: ScanPolicy,
    book?: RobotsBook,
): Promise<FirstReads | undefined> => {
    const { fetcher, load, record } = state;
    const host = URL.canParse(origin) ? new URL(origin).hostname : "";
    const variant = host === "" ? undefined : hostVariant(host);
    const probes = profile.hostProbes ? hostProbes(origin, host, variant) : [];

    const [start, requestedRobots] = await Promise.all([
        load(`${origin}/`, "start"),
        load(`${origin}/robots.txt`, "robots", book === undefined ? undefined : { isPublicFile: true }),
        // The file of a probe's own host is read together with the start page, not before it.
        ...probes.map(async (url) => (book === undefined ? load(url, "probe") : loadProbe(state, book, url))),
    ]);

    // The start page redirected into a path the file closes: no sitemap, navigation, legal page or sample is read after it.
    if (state.robotsBlocked !== undefined) {
        return undefined;
    }

    const site = hostWithoutWww(start ? new URL(start.finalUrl).hostname : host);
    const landedOrigin = start ? new URL(start.finalUrl).origin : origin;
    const { isClosed, isOtherSite, isPathAllowed, isUnreadable, named, robots } = await robotsPolicy(
        state,
        {
            host,
            landedOrigin,
            origin,
            requested: requestedRobots,
            site,
            start,
        },
        book,
    );
    const onSite = named.filter((url) => isOnSite(url, site));
    // The default sitemaps sit on the host the start page ended on, which differs from the requested one after a redirect.
    // A guessed sitemap address is a page like another one: a check that follows robots.txt asks for it only when the file allows it.
    const defaults = policy.defaultSitemaps.filter((path) => book === undefined || isPathAllowed(path)).map((path) => `${landedOrigin}${path}`);
    const sitemapFiles = onSite.length > 0 ? onSite : defaults;

    const chosen = pagesFromStart(origin, start, profile);
    const { legalOverrides, ...selection } = chosen;

    // The legal pages the start page links to, whichever list they would be read from: an imprint in the navigation is as much an imprint.
    if (book !== undefined) {
        state.legalKeys = new Set([
            ...(start?.status === 200 ? findLegalPages({ origin: new URL(start.finalUrl).origin, pages: [start] }).map((entry) => urlKey(entry.url)) : []),
            ...Object.values(legalOverrides).map((url) => urlKey(url)),
        ]);
    }

    const { legal, navigation, pinned, wordpress } = book === undefined ? selection : await closedPagesLeftOut(state, book, selection, origin);

    // A robots.txt that could not be read closes the site for sitemaps: say so, so the sitemap rules do not report a site without one.
    if (!isOtherSite && isUnreadable) {
        state.incomplete.push({
            reason: state.incomplete.find((entry) => entry.role === "robots")?.reason ?? "error",
            role: "sitemap",
            url: defaults[0] ?? `${landedOrigin}/sitemap.xml`,
        });
    }

    const [discovered] = await Promise.all([
        discoverSitemaps({
            first: isClosed ? [] : sitemapFiles,
            isOnSite: (url) => isOnSite(url, site),
            limits: policy.sitemapLimits,
            readFile: async (url) => readSitemapFile(fetcher, url, site, record, book?.allows),
            // A file an index names is a page like another one: a check that follows robots.txt asks for it only when the file of its host allows it. The files robots.txt names itself are read, as the terms say.
            ...(book !== undefined && {
                isChildAllowed: book.allows,
                onChildClosed: (url: string) => {
                    state.incomplete.push({ reason: "page-not-read", role: "sitemap", url });
                },
            }),
        }),
        ...navigation.map(async (url) => load(url, "navigation")),
        ...legal.map(async (url) => load(url, "legal")),
        ...pinned.map(async (url) => load(url, "pinned")),
        ...(wordpress ? [load(`${origin}/wp-json/wp/v2/users`, "wordpress-users")] : []),
        // A start page that landed on another site is not this site's: its favicon and 404 are not asked for.
        ...(profile.siteProbes && !isOtherSite && start?.status === 200
            ? siteProbes(state, landedOrigin, start, book === undefined ? undefined : isPathAllowed)
            : []),
    ]);

    return { discovered, isClosed, isPathAllowed, legalPageOverrides: legalOverrides, robots, site, start };
};

/**
 * Asks for the status of up to `count` pages of the list, never one in `taken` (the scan reads those in full). The free check and a
 * caller without a budget ask for the first ones of the list, as they always did; a larger check spreads them over the sections.
 */
const checkStatusSample = async (
    state: ScanState,
    entries: ReadonlyArray<InventoryEntry>,
    taken: ReadonlySet<string | undefined>,
    count: number,
    isSpread: boolean,
): Promise<void> => {
    const urls = isSpread
        ? sampleOf({ budget: count, covered: new Set(), entries, taken })
        : entries
              .filter((entry) => !taken.has(urlKey(entry.url)))
              .slice(0, count)
              .map((entry) => entry.url);

    await Promise.all(urls.map(async (url) => state.record(await checkStatus(state.fetcher, url))));
};

/**
 * The rotation addresses this scan could never read: off the site, disallowed by robots.txt, or not on the page list it found. The
 * service must not keep asking for them first, so the scan reports them as attempted.
 */
const refusedRotation = (rotation: ReadonlyArray<string> | undefined, entries: ReadonlyArray<InventoryEntry>): string[] => {
    const listed = new Set(entries.map((entry) => urlKey(entry.url)));

    return (rotation ?? []).filter((url) => !listed.has(urlKey(url)));
};

/** Reads the sample the page list gives, or follows links when it has none, and checks the status of some sitemap addresses besides. */
const readSampleAndStatus = async (
    state: ScanState,
    first: FirstReads,
    profile: ScanProfile,
    policy: ScanPolicy,
): Promise<{ entries: InventoryEntry[]; isCut: boolean; refused: string[]; source: Inventory["source"] }> => {
    const { discovered, isClosed, isPathAllowed, site, start } = first;
    const { pages, readSample } = state;

    // A site that robots.txt closes, and a start page on another site: no page list, no sample and no status checks.
    if (isClosed) {
        return { entries: [], isCut: false, refused: [...(profile.sample?.rotation ?? [])], source: "links" };
    }

    const listed = inventoryFromSitemap(discovered.entries, isPathAllowed);
    const { sample } = profile;
    const rotation = sample?.rotation === undefined ? undefined : usableRotation(sample.rotation, site, isPathAllowed);
    const alreadyRead = keysOfPages(pages);
    // The pages every check reads (start page, navigation, legal and pinned pages) are not part of the budget; the cap on all pages is.
    const remaining = Math.max(0, Math.min(policy.budget, MAX_SAMPLE_PAGES - readPages(pages).length));
    const planned =
        sample === undefined
            ? []
            : sampleOf({
                  budget: remaining,
                  covered: sectionsOfPages(pages, listed.entries),
                  entries: listed.entries,
                  onlySections: sample.onlySections,
                  rotation,
                  taken: alreadyRead,
              });
    // The status checks are started first: when the deadline cuts the sample short it is the sample that loses, not the checks.
    const statusChecks = checkStatusSample(
        state,
        listed.entries,
        new Set([...alreadyRead, ...planned.map((url) => urlKey(url))]),
        profile.sitemapStatusChecks,
        policy.spreadStatusChecks,
    );

    if (sample !== undefined && listed.entries.length === 0 && start?.status === 200) {
        const followed = await followLinks({
            budget: remaining,
            isPathAllowed,
            onlySections: sample.onlySections,
            pages: readPages(pages),
            read: async (urls) => readSample(urls, site),
            rotation,
            site,
        });

        state.notReached.push(...followed.notReached);
        await statusChecks;

        return { entries: followed.entries, isCut: followed.truncated, refused: refusedRotation(sample.rotation, followed.entries), source: "links" };
    }

    const answers = await readSample(planned, site);

    state.notReached.push(...planned.filter((_url, index) => answers[index] === undefined));
    await statusChecks;

    return {
        entries: listed.entries,
        isCut: discovered.truncated || listed.truncated,
        refused: refusedRotation(sample?.rotation, listed.entries),
        source: "sitemap",
    };
};

/** What a scan answers when the start page was not read: no page and no list, with the reason, and the refusal of the site's file when that is the reason. */
const stoppedScan = (origin: string, reason: "error" | "page-not-read", robotsBlocked: RobotsBlock | undefined): HttpScan => ({
    checkedAt: new Date().toISOString(),
    incomplete: [{ reason, role: "start", url: `${origin}/` }],
    notReached: [],
    origin,
    pages: [],
    robots: { kind: "closed" },
    ...(robotsBlocked !== undefined && { robotsBlocked }),
});

/**
 * Loads the page set: the start page, robots.txt, the sitemap files it names, up to 8 pages from the start page's
 * navigation, the legal pages the start page links to (the start page and these together at most 6, and a page that
 * the navigation already brought in is not read twice), up to 20 sitemap URLs by status only (spread over the sections of
 * the site), the host and scheme variants for the redirect check and, for a WordPress site, the public user list. A `profile`
 * that asks for less reads less of that, and always the start page, robots.txt, the sitemap files and the navigation.
 *
 * With a `sample` in the profile it then reads more of the site: one page of each section of the page list, and the pages of
 * the rotation, up to the budget. The page list comes from the sitemap files (index files down to three levels, gzip files
 * too, at most 50 files and 10,000 addresses) or, without a usable sitemap, from the links of the pages it reads. Addresses
 * robots.txt disallows for this check are not in the list and are not read.
 */
const scanSite = async (input: string, options: FetchOptions = {}, profile: ScanProfile = FULL_SCAN): Promise<HttpScan> => {
    const origin = originOf(input);
    const policy = policyOf(profile);
    const fetcher = createFetcher(options);
    // A check that follows robots.txt asks for nothing before the file of the start page's host allows it, and holds every redirect to the file of the host it leads to.
    const book = profile.respectRobots === true ? createRobotsBook(fetcher) : undefined;
    const state = createScanState(fetcher, book);

    try {
        const landing = book === undefined ? undefined : await landStartPage(fetcher, book, origin);

        if (landing !== undefined && landing.kind !== "open") {
            // A site that is not there is a start page that did not answer; one whose file closes it is a page that was not asked for.
            // The gate saw the start page answer, so a landing that is closed now is a redirect it took since: the file of where it leads is the reason the page was not read.
            return stoppedScan(origin, landing.kind === "unreachable" ? "error" : "page-not-read", landing.kind === "blocked" ? landing.reason : undefined);
        }

        const first = await readFirstPages(state, origin, profile, policy, book);

        // The start page led, after the gate saw it answer, into a path the file closes: nothing more of the site is read, and what was read is not kept.
        if (first === undefined) {
            return stoppedScan(origin, "page-not-read", state.robotsBlocked);
        }

        const { entries, isCut, refused, source } = await readSampleAndStatus(state, first, profile, policy);
        const hasOverrides = Object.keys(first.legalPageOverrides).length > 0;

        return {
            checkedAt: new Date().toISOString(),
            incomplete: state.incomplete,
            inventory:
                entries.length > 0 || profile.sample !== undefined
                    ? finalizeInventory(source, entries, isCut, state.pages, [...state.notReached, ...refused])
                    : undefined,
            ...(hasOverrides && { legalPageOverrides: first.legalPageOverrides }),
            notReached: state.notReached,
            origin,
            pages: state.pages,
            robots: first.robots,
            sitemapTruncated: first.discovered.truncated,
            sitemapUrls: first.discovered.entries.map((entry) => entry.url),
        };
    } finally {
        fetcher.dispose();
    }
};

export type { SampleProfile, ScanProfile };
export { FULL_SCAN, scanSite };
