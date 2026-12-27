import { createHash } from "node:crypto";

import { isAllowedUrl, isEverythingAllowed, isNothingAllowed, robotsAllows } from "@/lib/site-check/discover/robots";
import type { FetchOptions, Outcome, RequestInit } from "@/lib/site-check/fetch.server";
import { createFetcher, FETCH_LIMITS, REDIRECT_STATUSES, USER_AGENT } from "@/lib/site-check/fetch.server";
import type { AskedLink, BrokenLink, HttpScan, KnownLink, LinkCheck, LinkReport, LinkRotation, ScanRobots } from "@/lib/site-check/http-types";
import isBrokenStatus from "@/lib/site-check/links/broken-status";
import { LINK_BUDGET, LINK_DEADLINE_MS, LINK_MAX_FOUND, LINK_ROBOTS_BYTES, LINK_TIMEOUT_MS } from "@/lib/site-check/links/limits";
import planLinks from "@/lib/site-check/links/plan";
import { judgedPages } from "@/lib/site-check/rules/legal/shared";
import { hostWithoutWww, isOnSite, startPage } from "@/lib/site-check/scan/scan";

/**
 * The link check of a service run: asks for the status of the addresses the pages link to (`links/plan.ts` chooses them) and says
 * which of them are broken. Every request goes through the fetcher of `fetch.server.ts`, so the guard that refuses non-public
 * addresses applies to each address and each redirect. The check has a fetcher, and so a deadline, of its own: it runs after the
 * pages are read, and what it does not finish in time is reported as unanswered, not as broken.
 *
 * An address is asked with HEAD, and with GET when the server answers HEAD with 405 or 501 or the connection is refused or broken off
 * (a retry that, failing too, makes the link broken); neither reads a body. Redirects are
 * followed here, one request each, so that a circle is told from a long chain. Every request takes at most 5 seconds.
 *
 * An address that the robots.txt of its site disallows for the check is not asked, nor is any address a redirect leads to. For the site
 * itself that is the robots.txt the scan read; for another site the check reads its robots.txt once, as one of the four requests it
 * makes to that host (every request counts: the robots.txt, a retry, each hop of a redirect, whichever address it is for), through the
 * same fetcher. A host that has used its four requests leaves the rest of its addresses unanswered, and a host's addresses are asked one
 * after the other. As RFC 9309 (2.3.1) has it, a robots.txt that is missing (4xx) allows everything and one that answers a server error, or
 * not in time, closes the host. A robots.txt that cannot be fetched because the host does not exist, its certificate is not valid or
 * it refuses the connection says nothing about the paths: the link's own request fails the same way and is reported as broken.
 */

/** The answers to HEAD that say the server does not support it. */
const HEAD_UNSUPPORTED = new Set([405, 501]);
/** Answers that say the check may not look, not that the link is broken. */
const NOT_TO_JUDGE = new Set([401, 403, 429]);
/** The longest page address a row of the service holds; a longer one is sent shortened. */
const MAX_PAGE_ADDRESS = 512;
const PAGES_PER_ADDRESS = 3;

/** What asking for one address came to. */
type Verdict = { broken: Omit<BrokenLink, "isInternal" | "url"> } | { kind: "excluded" | "ok" | "unanswered" | "unclear" };

/** A page address as the service keeps it: a long one is cut and ends in a hash of the whole, so the same page is the same string every time. */
const shortPage = (page: string): string =>
    page.length <= MAX_PAGE_ADDRESS ? page : `${page.slice(0, MAX_PAGE_ADDRESS - 17)}~${createHash("sha256").update(page).digest("hex").slice(0, 16)}`;

/** Counts the requests one address uses. */
interface Used {
    add: () => void;
    count: () => number;
}

const createUsed = (): Used => {
    let requests = 0;

    return {
        add: () => {
            requests += 1;
        },
        count: () => requests,
    };
};

/** One request as the link check sends it: the address, how to ask, and a counter of the requests this address has used. */
type Send = (url: string, init: RequestInit, used?: Used) => Promise<Outcome>;

/** A connection the server refused or broke off, which a second try may get through. */
const isDropped = (outcome: Outcome): boolean => "incomplete" in outcome && (outcome.incomplete.detail === "refused" || outcome.incomplete.detail === "reset");

/**
 * HEAD first. GET follows when the server does not support HEAD (405, 501), and also when the connection was refused or broken off,
 * because some servers drop a HEAD and answer a GET; the answer of that second try stands.
 */
const ask = async (send: Send, url: string, used: Used): Promise<Outcome> => {
    const head = await send(url, { method: "HEAD", statusOnly: true }, used);

    return ("page" in head && HEAD_UNSUPPORTED.has(head.page.status)) || isDropped(head) ? send(url, { statusOnly: true }, used) : head;
};

const verdictOfStatus = (status: number): Verdict => {
    if (isBrokenStatus(status)) {
        return { broken: { problem: "status", status } };
    }

    return { kind: status >= 400 || NOT_TO_JUDGE.has(status) ? "unclear" : "ok" };
};

const verdictOfFailure = (failure: Extract<Outcome, { incomplete: unknown }>["incomplete"], isInternal: boolean): Verdict => {
    if (failure.reason === "deadline") {
        return { kind: "unanswered" };
    }

    if (failure.detail === "dns") {
        return { broken: { problem: "dns" } };
    }

    if (failure.detail === "tls") {
        return { broken: { problem: "tls" } };
    }

    if (failure.detail === "refused" || failure.detail === "reset") {
        return { broken: { problem: failure.detail } };
    }

    // A timeout on another site says as much about its server as about the link; on the site itself it is a page that does not answer.
    return isInternal && failure.reason === "timeout" ? { broken: { problem: "timeout" } } : { kind: "unclear" };
};

/** What the robots.txt of one site allows the check: the paths its rules allow, or the whole site, or none of it; or no answer before the deadline. */
type SiteRobots = { isPathAllowed: (pathWithQuery: string) => boolean } | { kind: "unanswered" };

const ALLOW_ALL: SiteRobots = { isPathAllowed: isEverythingAllowed };

/** What a robots.txt of the scan says about the site's own addresses. Undefined when it has to be fetched like another site's. */
const robotsOfScan = (robots: ScanRobots | undefined): SiteRobots | undefined => {
    switch (robots?.kind) {
        case "closed": {
            return { isPathAllowed: isNothingAllowed };
        }
        case "other-site": {
            return undefined;
        }
        case "rules": {
            return { isPathAllowed: robotsAllows(robots.body, USER_AGENT) };
        }
        default: {
            return ALLOW_ALL;
        }
    }
};

/** What a robots.txt that could not be fetched says: nothing before the deadline, no objection when the host is dead (the link's own request reports it), else the host is closed. */
const robotsOfFailure = ({ detail, reason }: Extract<Outcome, { incomplete: unknown }>["incomplete"]): SiteRobots => {
    if (reason === "deadline") {
        return { kind: "unanswered" };
    }

    // A host that is gone, refuses us or has a bad certificate is reported by the link's own request, which fails the same way.
    const isDead = detail === "dns" || detail === "tls" || detail === "refused" || detail === "reset" || reason === "blocked";

    return isDead ? ALLOW_ALL : { isPathAllowed: isNothingAllowed };
};

/**
 * Fetches the robots.txt of a host and says what it allows. Redirects are followed here, one counted request each, up to the fetcher's
 * limit; more than that counts as no file (RFC 9309, 2.3.1.2).
 */
const fetchRobots = async (send: Send, origin: string): Promise<SiteRobots> => {
    let current = `${origin}/robots.txt`;

    for (let hop = 0; hop <= FETCH_LIMITS.redirects; hop += 1) {
        // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after the previous answer
        const outcome = await send(current, { noRedirect: true });

        if ("incomplete" in outcome) {
            return robotsOfFailure(outcome.incomplete);
        }

        const { body, headers, status } = outcome.page;
        const { location } = headers;

        if (location !== undefined && REDIRECT_STATUSES.has(status) && URL.canParse(location, current)) {
            current = new URL(location, current).href;

            continue;
        }

        if (status >= 500) {
            return { isPathAllowed: isNothingAllowed };
        }

        return status >= 200 && status < 300 ? { isPathAllowed: robotsAllows(body, USER_AGENT) } : ALLOW_ALL;
    }

    return ALLOW_ALL;
};

interface LinkCheckOptions {
    /** The time the check may take, in milliseconds, at most `LINK_DEADLINE_MS`. */
    deadlineMs?: number | undefined;
    /** The transport and resolver, which tests replace. */
    fetch?: FetchOptions | undefined;
    /** The links the service knows of, to ask in turn and to carry over. Without it the check asks for the links of the pages only. */
    rotation?: LinkRotation | undefined;
    /** The instant the run must be done with the link check, as epoch milliseconds: the check takes what is left until then. */
    until?: number | undefined;
}

const isBroken = (verdict: Verdict): verdict is { broken: Omit<BrokenLink, "isInternal" | "url"> } => "broken" in verdict;

/** What became of one address, for the rules and for the service's list. */
interface Entry {
    isInternal: boolean;
    requests: number;
    verdict: Verdict;
}

/** One address and what became of it, for the service's list, with a few of the pages that link to it. */
const askedOf = (url: string, entry: Entry, pages: ReadonlyArray<string>): AskedLink => {
    const { isInternal, requests, verdict } = entry;
    const named = pages.slice(0, PAGES_PER_ADDRESS).map((page) => shortPage(page));

    if (isBroken(verdict)) {
        return { isInternal, pages: named, problem: verdict.broken.problem, requests, state: "broken", status: verdict.broken.status, url };
    }

    return { isInternal, pages: named, requests, state: verdict.kind, url };
};

/**
 * What the service keeps of a check: what was asked, every target of the pages that were read (cut at a total, which pages it cut are
 * returned too), and the known addresses a page no longer links to. Pages go by their shortened address, the way the service keeps them.
 */
const reportOf = (
    plan: ReturnType<typeof planLinks>,
    entries: ReadonlyMap<string, Entry>,
    rotation: LinkRotation | undefined,
): { cut: Set<string>; report: LinkReport } => {
    let room = LINK_MAX_FOUND;
    const cut = new Set<string>();
    const found: LinkReport["found"] = [];

    for (const { page, targets } of plan.pages) {
        if (targets.length > room) {
            cut.add(page);

            continue;
        }

        room -= targets.length;
        found.push({ page: shortPage(page), targets });
    }

    const pagesOf = new Map<string, string[]>();

    for (const { page, targets } of plan.pages) {
        for (const target of targets) {
            pagesOf.set(target, [...(pagesOf.get(target) ?? []), page]);
        }
    }

    const targetsOf = new Map(plan.pages.map(({ page, targets }) => [shortPage(page), new Set(targets)]));
    const dropped = (rotation?.known ?? []).flatMap((entry) =>
        entry.pages.flatMap((page) => {
            const targets = targetsOf.get(page);

            return targets === undefined || targets.has(entry.url) ? [] : [{ page, url: entry.url }];
        }),
    );

    return {
        cut,
        report: { asked: Array.from(entries, ([url, entry]) => askedOf(url, entry, pagesOf.get(url) ?? [])), dropped, found, isFoundCut: cut.size > 0 },
    };
};

/**
 * Asks for the addresses the judged pages link to. Undefined when there is nothing to check: the start page did not load, so no page
 * was read.
 */
const checkLinks = async (scan: HttpScan, options: LinkCheckOptions = {}): Promise<LinkCheck | undefined> => {
    const start = startPage(scan);
    const { pages } = judgedPages(scan);

    if (start?.status !== 200 || pages.length === 0) {
        return undefined;
    }

    const site = hostWithoutWww(new URL(start.finalUrl).hostname);
    const plan = planLinks(pages, site, options.rotation);
    const ownRobots = robotsOfScan(scan.robots);
    const deadlineMs = Math.max(0, Math.min(options.deadlineMs ?? LINK_DEADLINE_MS, LINK_DEADLINE_MS, (options.until ?? Infinity) - Date.now()));
    const fetcher = createFetcher({
        ...options.fetch,
        deadlineMs,
        maxBodyBytes: LINK_ROBOTS_BYTES,
        requestTimeoutMs: Math.min(options.fetch?.requestTimeoutMs ?? LINK_TIMEOUT_MS, LINK_TIMEOUT_MS),
    });
    const hostOf = (url: string): string => hostWithoutWww(new URL(url).hostname);
    const requestsTo = new Map<string, number>();
    // The site's own host is not limited: the budget of the check is. Another host gets `externalPerHost` requests, whatever they are for.
    const send: Send = async (url, init, used) => {
        const host = hostOf(url);

        if (host !== site) {
            const sent = requestsTo.get(host) ?? 0;

            if (sent >= LINK_BUDGET.externalPerHost) {
                // The host's requests are used up: the address stays unanswered, as if the deadline had cut it.
                return { incomplete: { reason: "deadline", role: "link", url } };
            }

            requestsTo.set(host, sent + 1);
        }

        used?.add();

        return fetcher.get(url, "link", init);
    };
    const robotsOf = new Map<string, Promise<SiteRobots>>();
    const robotsFor = async (url: string): Promise<SiteRobots> => {
        const host = hostOf(url);

        if (host === site && ownRobots !== undefined) {
            return ownRobots;
        }

        const known = robotsOf.get(host) ?? fetchRobots(send, new URL(url).origin);

        robotsOf.set(host, known);

        return known;
    };

    /** Follows an address to its answer, by hand, so that a circle of redirects is found, a chain longer than the limit is only unclear, and every hop is held to the robots.txt of its host. */
    const judge = async (address: string, isInternal: boolean, used: Used): Promise<Verdict> => {
        const seen = new Set<string>();
        let current = address;

        for (let hop = 0; hop <= FETCH_LIMITS.redirects; hop += 1) {
            if (seen.has(current)) {
                return { broken: { problem: "loop" } };
            }

            seen.add(current);

            // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after the previous answer
            const robots = await robotsFor(current);

            if ("kind" in robots) {
                return { kind: "unanswered" };
            }

            if (!isAllowedUrl(robots.isPathAllowed, current)) {
                return { kind: "excluded" };
            }

            // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after the previous answer
            const outcome = await ask(send, current, used);

            if ("incomplete" in outcome) {
                return verdictOfFailure(outcome.incomplete, isInternal);
            }

            const { headers, status } = outcome.page;
            const { location } = headers;

            if (location === undefined || !REDIRECT_STATUSES.has(status) || !URL.canParse(location, current)) {
                return verdictOfStatus(status);
            }

            const next = new URL(location, current);

            next.hash = "";
            current = next.href;
        }

        return { kind: "unclear" };
    };

    // The addresses of one other host are asked one after the other, in the order of the window, so that its four requests go to the first ones.
    const queues = new Map<string, Promise<unknown>>();
    const inTurn = async <T>(host: string, task: () => Promise<T>): Promise<T> => {
        const before = queues.get(host);
        const next = (async (): Promise<T> => {
            await before;

            return task();
        })();

        // The next address of the host waits for this one to end, however it ends.
        queues.set(
            host,
            (async () => {
                try {
                    await next;
                } catch {
                    // Its own caller sees the failure.
                }
            })(),
        );

        return next;
    };
    const askFor = async (url: string, isInternal: boolean): Promise<Entry> => {
        const used = createUsed();
        const run = async (): Promise<Verdict> => (deadlineMs === 0 ? { kind: "unanswered" } : judge(url, isInternal, used));
        const verdict = await (hostOf(url) === site ? run() : inTurn(hostOf(url), run));

        return { isInternal, requests: used.count(), verdict };
    };

    try {
        const entries = new Map(await Promise.all(plan.addresses.map(async ({ isInternal, url }) => [url, await askFor(url, isInternal)] as const)));
        const answers = Array.from(entries.values(), (entry) => entry.verdict);

        const count = (kind: "excluded" | "unanswered" | "unclear"): number => answers.filter((verdict) => "kind" in verdict && verdict.kind === kind).length;
        const knownBy = new Map((options.rotation?.known ?? []).map((entry): [string, KnownLink] => [entry.url, entry]));
        const isUnanswered = (url: string): boolean => {
            const verdict = entries.get(url)?.verdict;

            return verdict !== undefined && "kind" in verdict && verdict.kind === "unanswered";
        };
        const isDefinite = (url: string): boolean => {
            const verdict = entries.get(url)?.verdict;

            return verdict !== undefined && (isBroken(verdict) || ("kind" in verdict && verdict.kind === "ok"));
        };

        // An address that was not asked, or got no answer that says anything, keeps what the service knows of it: a broken link stays reported.
        const brokenOn = (url: string): BrokenLink | undefined => {
            const entry = entries.get(url);

            if (entry !== undefined && isBroken(entry.verdict)) {
                return { ...entry.verdict.broken, isInternal: entry.isInternal, url };
            }

            const carried = isDefinite(url) ? undefined : knownBy.get(url)?.broken;

            return carried === undefined ? undefined : { ...carried, isInternal: isOnSite(url, site), url };
        };
        const { cut, report } = reportOf(plan, entries, options.rotation);

        return {
            checked: plan.addresses.length - count("excluded"),
            excluded: count("excluded"),
            notAsked: plan.notAsked,
            pages: plan.pages.map(({ page, targets }) => {
                return {
                    broken: targets.map((url) => brokenOn(url)).filter((link): link is BrokenLink => link !== undefined),
                    // With the service's list, a target that was not asked keeps its earlier answer, so a page is judged unless that list was cut, or the
                    // page's targets were cut from what the service is told (a broken one could not be kept). Without it, unless an address chosen for the page got no answer.
                    isCovered:
                        !cut.has(page) &&
                        (options.rotation === undefined
                            ? targets.every((url) => !isUnanswered(url))
                            : !options.rotation.isKnownCut || targets.every((url) => isDefinite(url))),
                    page,
                };
            }),
            report,
            unanswered: count("unanswered"),
            unclear: count("unclear"),
        };
    } finally {
        fetcher.dispose();
    }
};

export type { LinkCheckOptions };
export { checkLinks };
