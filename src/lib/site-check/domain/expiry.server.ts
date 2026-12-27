import { registrableDomain } from "@/lib/public-url/public-suffix";
import { checkUrl } from "@/lib/public-url/url";
import type { Resolver, Transport } from "@/lib/site-check/fetch.server";
import { createGuardedLookup, createNodeTransport, readBody, REDIRECT_STATUSES, USER_AGENT } from "@/lib/site-check/fetch.server";
import type { DomainExpiry } from "@/lib/site-check/http-types";

/**
 * When a domain expires, from the registry's RDAP service. The IANA bootstrap file says which RDAP service answers for a
 * top-level domain; it is cached for a day. Only the registrable domain is sent, nothing else about the site. That domain
 * is read from the Public Suffix List (`example.co.uk`, not `co.uk`), and a site under a shared suffix such as `netlify.app`
 * gets no lookup, since its name belongs to the provider.
 *
 * A lookup never throws and never holds up a run: one deadline covers the bootstrap and the query, and anything that goes
 * wrong is a `failed` answer. A registry that publishes no expiry date (DENIC for `.de`) gives `no-date`.
 */

const BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";
const BOOTSTRAP_TTL_MS = 24 * 60 * 60 * 1000;
const DEADLINE_MS = 4000;
const MAX_BYTES = 512 * 1024;

/** A bootstrap that failed is not asked for again for this long, so a registry that is down costs the checks one wait, not one each. */
const BOOTSTRAP_FAILURE_TTL_MS = 60 * 1000;
/** Redirects followed for one document. A registry answers directly; a longer chain is not followed. */
const MAX_REDIRECTS = 3;
const JSON_TYPES = new Set(["application/json", "application/rdap+json"]);

/** Gets one JSON document. Tests replace it so they never touch the network. */
type JsonFetch = (url: string, signal: AbortSignal) => Promise<unknown>;

interface ExpiryOptions {
    /** The deadline for the whole lookup in milliseconds. Default 4000. */
    deadlineMs?: number;
    fetchJson?: JsonFetch | undefined;
    /** Resolves host names for the guarded sockets. Tests replace it. Ignored when `transport` is given. */
    resolve?: Resolver | undefined;
    /** The network layer. Tests replace it so they never touch the network. Default: sockets that connect to public addresses only. */
    transport?: Transport | undefined;
}

/** RDAP service base URLs by top-level domain. */
type Bootstrap = Map<string, string>;

interface BootstrapCache {
    failure: { at: number; error: unknown } | undefined;
    loadedAt: number;
    /** The load in flight, shared by every lookup that starts while it runs. */
    pending: Promise<Bootstrap> | undefined;
    services: Bootstrap | undefined;
}

const cached: BootstrapCache = { failure: undefined, loadedAt: 0, pending: undefined, services: undefined };

interface Loose {
    [key: string]: unknown;
}

const isRecord = (value: unknown): value is Loose => typeof value === "object" && value !== null;

const mediaTypeOf = (contentType: string | undefined): string => (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";

/**
 * Gets a JSON document over https and follows at most `MAX_REDIRECTS` redirects by hand. Every URL, the first and each
 * redirect target, must be https and pass the same URL check as the pages of a site (no private or loopback address
 * literal, no odd port); a host name is resolved by the transport's guarded lookup, which refuses a private address.
 * All hops share the caller's signal, so the lookup's deadline covers the whole chain.
 */
const createNetworkJson =
    (transport: Transport): JsonFetch =>
    async (start, signal) => {
        let current = start;

        for (let redirects = 0; ; redirects += 1) {
            const checked = checkUrl(current);

            if ("error" in checked || checked.url.protocol !== "https:") {
                throw new Error("refused");
            }

            const local = new AbortController();

            try {
                // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after its URL is checked
                const response = await transport({
                    headers: { accept: "application/rdap+json, application/json", "user-agent": USER_AGENT },
                    method: "GET",
                    signal: AbortSignal.any([signal, local.signal]),
                    url: checked.url,
                });
                const headers = Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name.toLowerCase(), value]));
                const { location } = headers;

                if (location !== undefined && REDIRECT_STATUSES.has(response.status)) {
                    if (redirects >= MAX_REDIRECTS || !URL.canParse(location, current)) {
                        throw new Error("redirects");
                    }

                    current = new URL(location, current).href;

                    continue;
                }

                if (response.status < 200 || response.status > 299) {
                    throw new Error(`status ${String(response.status)}`);
                }

                if (!JSON_TYPES.has(mediaTypeOf(headers["content-type"]))) {
                    throw new Error("not json");
                }

                // eslint-disable-next-line no-await-in-loop -- the final answer, read once
                const body = await readBody(response.body, headers, MAX_BYTES, signal);

                if (body.truncated) {
                    throw new Error("too large");
                }

                return JSON.parse(body.text) as unknown;
            } finally {
                // Releases the socket: after a redirect, a refusal and the body.
                local.abort();
            }
        }
    };

const parseBootstrap = (document: unknown): Bootstrap => {
    const services: Bootstrap = new Map();
    const entries = isRecord(document) && Array.isArray(document.services) ? (document.services as unknown[]) : [];

    for (const entry of entries) {
        const [tlds, urls] = Array.isArray(entry) ? (entry as unknown[]) : [];
        const base = Array.isArray(urls) ? urls.find((url): url is string => typeof url === "string" && url.startsWith("https://")) : undefined;

        const names: unknown[] = Array.isArray(tlds) ? tlds : [];

        for (const tld of names) {
            if (typeof tld === "string" && base !== undefined) {
                services.set(tld.toLowerCase(), base);
            }
        }
    }

    return services;
};

const loadBootstrap = async (fetchJson: JsonFetch, signal: AbortSignal, now: number): Promise<Bootstrap> => {
    if (cached.services !== undefined && now - cached.loadedAt < BOOTSTRAP_TTL_MS) {
        return cached.services;
    }

    if (cached.failure !== undefined && now - cached.failure.at < BOOTSTRAP_FAILURE_TTL_MS) {
        throw cached.failure.error;
    }

    if (cached.pending !== undefined) {
        return cached.pending;
    }

    const pending = (async (): Promise<Bootstrap> => {
        try {
            const services = parseBootstrap(await fetchJson(BOOTSTRAP_URL, signal));

            cached.failure = undefined;
            cached.loadedAt = now;
            cached.services = services;

            return services;
        } catch (error) {
            cached.failure = { at: now, error };

            throw error;
        }
    })();
    const done = (): void => {
        cached.pending = undefined;
    };

    cached.pending = pending;
    // Both handlers, so the settled promise is released whichever way it ended and no second rejection goes unhandled.
    void pending.then(done, done);

    return pending;
};

/** The expiration event of an RDAP domain object, as an ISO date, or undefined when there is none. */
const expirationOf = (document: unknown): string | undefined => {
    const events = isRecord(document) && Array.isArray(document.events) ? (document.events as unknown[]) : [];

    for (const event of events) {
        if (!(isRecord(event) && event.eventAction === "expiration" && typeof event.eventDate === "string")) {
            continue;
        }

        const time = Date.parse(event.eventDate);

        if (!Number.isNaN(time)) {
            return new Date(time).toISOString();
        }
    }

    return undefined;
};

const isTimeout = (error: unknown): boolean => error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");

/** Looks up when the registrable domain of `host` expires. `now` is the instant used to age the cached bootstrap. */
const lookupDomainExpiry = async (host: string, options: ExpiryOptions = {}, now = Date.now()): Promise<DomainExpiry> => {
    const domain = registrableDomain(host, { privateSuffixes: false });

    // A name under a shared suffix (`site.netlify.app`) is registered with the host's provider, not by the site's owner: the registry would
    // answer for `netlify.app`, whose date says nothing about this site. The site's own name is reported, no registry is asked.
    const site = registrableDomain(host);

    if (site !== domain) {
        return { domain: site, status: "no-date" };
    }

    const fetchJson = options.fetchJson ?? createNetworkJson(options.transport ?? createNodeTransport(createGuardedLookup(options.resolve)));
    const signal = AbortSignal.timeout(options.deadlineMs ?? DEADLINE_MS);
    const tld = domain.split(".").at(-1) ?? "";

    const query = async (): Promise<DomainExpiry> => {
        const services = await loadBootstrap(fetchJson, signal, now);
        const base = services.get(tld);

        if (base === undefined) {
            return { domain, status: "no-date" };
        }

        const service = new URL(`domain/${encodeURIComponent(domain)}`, base.endsWith("/") ? base : `${base}/`);

        if ("error" in checkUrl(service.href)) {
            return { domain, reason: "error", status: "failed" };
        }

        const expiresOn = expirationOf(await fetchJson(service.href, signal));

        return expiresOn === undefined ? { domain, status: "no-date" } : { domain, expiresOn, status: "found" };
    };
    // A fetch that ignores the signal must not outlive the deadline.
    const expired = new Promise<never>((_resolve, reject) => {
        signal.addEventListener(
            "abort",
            () => {
                reject(new DOMException("deadline", "TimeoutError"));
            },
            { once: true },
        );
    });

    try {
        return await Promise.race([query(), expired]);
    } catch (error) {
        return { domain, reason: isTimeout(error) || signal.aborted ? "timeout" : "error", status: "failed" };
    }
};

/** Forgets the cached bootstrap. For tests. */
const resetBootstrapCache = (): void => {
    cached.failure = undefined;
    cached.pending = undefined;
    cached.services = undefined;
};

export type { ExpiryOptions, JsonFetch };
export { BOOTSTRAP_URL, lookupDomainExpiry, resetBootstrapCache };
