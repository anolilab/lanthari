import registrableDomain from "@/lib/public-url/domain";
import { isAllowedUrl, isEverythingAllowed, isNothingAllowed, robotsAllows } from "@/lib/site-check/discover/robots";
import type { Fetcher, FetchOptions } from "@/lib/site-check/fetch.server";
import { createFetcher, FETCH_LIMITS, REDIRECT_STATUSES, USER_AGENT } from "@/lib/site-check/fetch.server";
import { hostLedger } from "@/lib/site-check/host-ledger";
import type { RobotsBlock, ScanRobots } from "@/lib/site-check/http-types";
import { isRobotsTxt } from "@/lib/site-check/scan/sitemap";

/**
 * What a check that follows robots.txt on every page (the one-off free check, which needs no proof of the domain) reads before it reads anything. The
 * site's robots.txt is read as the page loader reads it (`robotsPolicy` in `scan-site.server.ts`): a missing file or one that is no robots.txt allows everything, a
 * server error or no answer allows nothing, anything else is the rules for the check. Then the start page is followed to where it lands, one request at a
 * time, and no address is asked for before the robots.txt of its own host allows it: so a start page the site closes to the check, and a redirect to a host
 * or a path that its robots.txt closes, are never read, and the answer to a closed site is the verdict and no page.
 */

/** The time the gate may take: the robots.txt of up to a few hosts and the start page's redirects, which a slow site must not stretch. */
const GATE_MS = 15_000;

/** What one host's robots.txt allows the check. */
interface SiteRobots {
    /** The text of the file, when it is a robots.txt: the sitemaps it names are read from it. */
    body?: string;
    /** The host is not there: its name does not exist, it refuses or breaks off the connection, or its certificate is no good. That is a site that does not answer, not a robots.txt that cannot be read. */
    isDead: boolean;
    isPathAllowed: (pathWithQuery: string) => boolean;
    /** The file answered with a server error or not at all: nothing is allowed. */
    isUnreadable: boolean;
    /** The read was cut off by its fetcher's deadline: that is no answer of the site, so another read, with a deadline of its own, may still get one. */
    isCutOff?: boolean;
    /** The host was never reached: the address is not one the check may ask (a private address, a port other than the default), or its name points to one. That is no answer of the site either. */
    isUnreached?: boolean;
}

/** True when the host gave no answer of its own that robots.txt could be read from: it is not there, the check's deadline cut the read off, or the check may not ask it. A start page that leads there did not answer, and no refusal of the site is made of it. */
const isUnanswered = (robots: SiteRobots): boolean => robots.isDead || robots.isCutOff === true || robots.isUnreached === true;

/** The robots.txt of each host asked for, read once: a test of an address by the file of its own host. */
interface RobotsBook {
    /** Whether the robots.txt of the address's own host allows the check to read it. An address that is not a URL is not allowed. */
    allows: (url: string) => Promise<boolean>;
    of: (origin: string) => Promise<SiteRobots>;
}

/**
 * Reads the file as the page loader does, but for a check that must not read what it closes: every rule counts (`isUncapped`), and the file may redirect to any host, as robots.txt may (the
 * request still goes through the guard, so an address that is not public ends the chain unread).
 */
const readSiteRobots = async (fetcher: Fetcher, origin: string): Promise<SiteRobots> => {
    // The redirects of the file are followed here, one request each, so that a failure says on which hop it happened: only the host's own answer says whether the site is there.
    let outcome = await fetcher.get(`${origin}/robots.txt`, "robots", { noRedirect: true });
    let current = `${origin}/robots.txt`;
    let hops = 0;

    while ("page" in outcome && REDIRECT_STATUSES.has(outcome.page.status) && hops < FETCH_LIMITS.redirects) {
        const { location } = outcome.page.headers;

        if (location === undefined || !URL.canParse(location, current)) {
            break;
        }

        current = new URL(location, current).href;
        hops += 1;
        // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after the previous answer
        outcome = await fetcher.get(current, "robots", { noRedirect: true });
    }

    // A chain that does not end within the hops the fetcher allows is no file that can be read.
    const robots = "page" in outcome && !(REDIRECT_STATUSES.has(outcome.page.status) && outcome.page.headers.location !== undefined) ? outcome.page : undefined;

    if (robots === undefined || robots.status >= 500) {
        // A host that is gone, refuses or breaks off the connection, or has a bad certificate is reported by the request for its page, which fails the same way (as the link check reads it).
        // Only the first request says so: a file whose redirect leads to a host that is gone is a file that cannot be read, and the site that sent us there is there (RFC 9309, 2.3.1.2).
        const failure = "incomplete" in outcome ? outcome.incomplete : undefined;
        const isDead =
            hops === 0 &&
            failure !== undefined &&
            (failure.detail === "dns" || failure.detail === "refused" || failure.detail === "reset" || failure.detail === "tls");

        return {
            ...(failure?.reason === "deadline" && { isCutOff: true }),
            isDead,
            isPathAllowed: isNothingAllowed,
            // Only the host's own answer says whether it was reached: a file whose redirect leads somewhere the check may not go is a file of a site that is there.
            ...(hops === 0 && failure?.reason === "blocked" && !isDead && { isUnreached: true }),
            isUnreadable: true,
        };
    }

    return isRobotsTxt(robots)
        ? { body: robots.body, isDead: false, isPathAllowed: robotsAllows(robots.body, USER_AGENT, { isUncapped: true }), isUnreadable: false }
        : { isDead: false, isPathAllowed: isEverythingAllowed, isUnreadable: false };
};

/** What one check has read of each host's robots.txt, kept for the whole check: the later reads of the same check hold to the answer the gate got, so a file that answers differently the second time cannot change the verdict after the browsers ran. */
const readInChecks = new WeakMap<object, Map<string, Promise<SiteRobots>>>();

const createRobotsBook = (fetcher: Fetcher): RobotsBook => {
    const ledger = hostLedger();
    const read =
        ledger === undefined
            ? new Map<string, Promise<SiteRobots>>()
            : (readInChecks.get(ledger) ?? readInChecks.set(ledger, new Map()).get(ledger) ?? new Map());
    const of = async (origin: string): Promise<SiteRobots> => {
        const known = read.get(origin);

        if (known !== undefined) {
            return known;
        }

        const reading = readSiteRobots(fetcher, origin);

        read.set(origin, reading);
        // A read the deadline cut off is not kept: this caller gets the closed answer (nothing is read on a file that was not read), a later one asks again.
        void reading
            .then((answer) => {
                if (answer.isCutOff === true && read.get(origin) === reading) {
                    read.delete(origin);
                }
            })
            .catch(() => {
                // The callers that wait for the read see the failure; there is nothing to forget.
            });

        return reading;
    };

    return {
        allows: async (url) =>
            URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) ? isAllowedUrl((await of(new URL(url).origin)).isPathAllowed, url) : false,
        of,
    };
};

/**
 * The robots.txt of the hosts a page of the browser may come from, for the steps that open pages in a browser: `allows` answers whether a document may be requested, from the file of its own
 * host, read once for the whole check (the gate's reading is the one kept). `dispose` ends the requests it made.
 */
interface DocumentBook {
    allows: (url: string) => Promise<boolean>;
    dispose: () => void;
}

const openDocumentBook = (options: FetchOptions): DocumentBook => {
    const fetcher = createFetcher(options);

    return {
        allows: createRobotsBook(fetcher).allows,
        dispose: () => {
            fetcher.dispose();
        },
    };
};

/** The test of each scan result's rules, made once: the steps that apply the file to other addresses (the shop pages, the accessibility selection) share the one total budget the test has, instead of one each. */
const testOfRules = new WeakMap<object, (pathWithQuery: string) => boolean>();

/** The decision as the scan result carries it, for the steps that apply the file to other addresses (the link check, the shop pages, the accessibility selection). */
const allowsOfScan = (robots: ScanRobots | undefined): ((pathWithQuery: string) => boolean) => {
    switch (robots?.kind) {
        case "closed":
        case "other-site": {
            return isNothingAllowed;
        }
        case "rules": {
            const known = testOfRules.get(robots);

            if (known !== undefined) {
                return known;
            }

            const test = robotsAllows(robots.body, USER_AGENT, { isUncapped: true });

            testOfRules.set(robots, test);

            return test;
        }
        default: {
            return isEverythingAllowed;
        }
    }
};

type Landing = { isPathAllowed: (pathWithQuery: string) => boolean; kind: "open" } | { kind: "blocked"; reason: RobotsBlock } | { kind: "unreachable" };

/**
 * Follows the start page to where it lands without reading it: each address's robots.txt is read first, and the address is asked for only when the file allows it,
 * by a request that reads no body. Blocked when a host's robots.txt cannot be read (`unreadable`) or closes the address (`disallowed`); `unreachable` when the host
 * is not there at all (no such name, refused, a certificate that is no good), which is a site that does not answer and no robots.txt that cannot be read. A start page that does not
 * answer, answers with no redirect, leads to another website or redirects without end is `open`: the page loader reads it next and says why it is not a page, with
 * the same refusals as ever. `isPathAllowed` is the test of the host the start page landed on.
 */
const landStartPage = async (fetcher: Fetcher, book: RobotsBook, origin: string): Promise<Landing> => {
    let current = `${origin}/`;
    let landed = await book.of(origin);

    for (let hop = 0; hop <= FETCH_LIMITS.redirects; hop += 1) {
        const { origin: here } = new URL(current);

        // eslint-disable-next-line no-await-in-loop -- each address is asked for only after the file of its host has been read
        landed = await book.of(here);

        if (isUnanswered(landed)) {
            return { kind: "unreachable" };
        }

        if (landed.isUnreadable) {
            return { kind: "blocked", reason: "unreadable" };
        }

        if (!isAllowedUrl(landed.isPathAllowed, current)) {
            return { kind: "blocked", reason: "disallowed" };
        }

        // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after the previous answer
        const outcome = await fetcher.get(current, "start", { statusOnly: true });
        const location = "page" in outcome && REDIRECT_STATUSES.has(outcome.page.status) ? outcome.page.headers["location"] : undefined;

        if (location === undefined || !URL.canParse(location, current)) {
            return { isPathAllowed: landed.isPathAllowed, kind: "open" };
        }

        const next = new URL(location, current);

        // An address that leads to another website is not followed here: the page loader refuses it with its own reason.
        if (!/^https?:$/.test(next.protocol) || registrableDomain(next.hostname) !== registrableDomain(new URL(current).hostname)) {
            return { isPathAllowed: landed.isPathAllowed, kind: "open" };
        }

        current = next.href;
    }

    return { isPathAllowed: landed.isPathAllowed, kind: "open" };
};

/** The gate of a check that follows robots.txt, before any page of the site is read and any browser opens: the site's robots.txt closes the start page (`disallowed`) or cannot be read (`unreadable`), or the check may go on. Never throws for what a site does. */
const robotsGate = async (origin: string, options: FetchOptions = {}): Promise<Landing> => {
    const fetcher = createFetcher({ ...options, deadlineMs: Math.min(options.deadlineMs ?? GATE_MS, GATE_MS) });

    try {
        return await landStartPage(fetcher, createRobotsBook(fetcher), origin);
    } finally {
        fetcher.dispose();
    }
};

export type { DocumentBook, Landing, RobotsBook, SiteRobots };
export { allowsOfScan, createRobotsBook, isUnanswered, landStartPage, openDocumentBook, robotsGate };
