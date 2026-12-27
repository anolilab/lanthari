import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { isPublicIp } from "@/lib/public-url/url";

/**
 * The public-address check behind every request the checker makes. A host passes only when every address it resolves to
 * is public. The check resolves the name itself, so a caller that then lets another stack resolve it again leaves a gap
 * between the two lookups (DNS rebinding): connect through the checked address, or let a provider's network rules cover
 * the second lookup.
 *
 * `judgeHost` decides what a resolver's answer means for the engine's front door (`server/engine-server.ts`) and for the request guards of
 * the browser steps (`resolvesToPublic`, `createHostGuard`). The socket's lookup of the HTTP fetcher (`createGuardedLookup`) asks the same
 * question of every address with the same `isPublicIp`, on every connection, and keeps its own code because it must also hand the socket
 * the addresses it checked.
 */

const BRACKETS = /^\[|\]$/g;

type ResolveAddresses = (hostname: string) => Promise<{ address: string }[]>;

/**
 * What a host name comes to: `public` (it has addresses and all are public), `private` (at least one is not: private, loopback,
 * link-local, shared, unique-local, multicast, unspecified, reserved, or a mapped or NAT64 form of one of those), `no-address`
 * (DNS answered with nothing) or `error` (the lookup failed or ran out of time, which says nothing about the host).
 */
type HostVerdict = "error" | "no-address" | "private" | "public";

interface HostJudgement {
    /** What the resolver answered, empty for `error`. */
    addresses: string[];
    verdict: HostVerdict;
}

const resolveAll: ResolveAddresses = (hostname) => lookup(hostname, { all: true, verbatim: true });

/** Rejects when the lookup takes longer than `timeoutMs`, so a resolver that never answers cannot hold a request. */
const withinTime = async <T>(work: Promise<T>, timeoutMs: number): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;

    try {
        return await Promise.race([
            work,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    reject(new Error("the lookup timed out"));
                }, timeoutMs);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Resolves a host and judges every address it has. An address literal is judged as it is, without asking DNS. Never throws.
 * Without `timeoutMs` the lookup is left to the resolver's own limits.
 */
const judgeHost = async (hostname: string, resolve: ResolveAddresses = resolveAll, timeoutMs?: number): Promise<HostJudgement> => {
    const host = hostname.replaceAll(BRACKETS, "");

    if (isIP(host) !== 0) {
        return { addresses: [host], verdict: isPublicIp(host) ? "public" : "private" };
    }

    try {
        const answered = await (timeoutMs === undefined ? resolve(host) : withinTime(resolve(host), timeoutMs));
        const addresses = answered.map((entry) => entry.address);

        if (addresses.length === 0) {
            return { addresses, verdict: "no-address" };
        }

        return { addresses, verdict: addresses.every((address) => isPublicIp(address)) ? "public" : "private" };
    } catch {
        return { addresses: [], verdict: "error" };
    }
};

const resolvesToPublic = async (hostname: string, resolve: ResolveAddresses = resolveAll): Promise<boolean> =>
    (await judgeHost(hostname, resolve)).verdict === "public";

interface HostGuardOptions {
    /**
     * The most distinct hosts the guard looks up. A host past the limit is refused as if it were not public, never allowed, and is not
     * remembered, so a page that asks for a new host name in every request cannot cause an unbounded number of lookups or an unbounded
     * cache. A host looked up before the limit is still answered from the cache. Unlimited when missing.
     */
    maxHosts?: number | undefined;
    /** Called each time a host was refused only because of `maxHosts`. */
    onLimit?: (() => void) | undefined;
}

/** True when every address the host resolves to is public. Answers are cached for the length of one check. */
const createHostGuard = (resolve: ResolveAddresses = resolveAll, options: HostGuardOptions = {}): ((hostname: string) => Promise<boolean>) => {
    const cache = new Map<string, Promise<boolean>>();
    const { maxHosts = Number.POSITIVE_INFINITY } = options;

    return async (hostname: string): Promise<boolean> => {
        const cached = cache.get(hostname);

        if (cached) {
            return cached;
        }

        if (cache.size >= maxHosts) {
            options.onLimit?.();

            return false;
        }

        const result = resolvesToPublic(hostname, resolve);

        cache.set(hostname, result);

        return result;
    };
};

export type { HostGuardOptions, HostJudgement, HostVerdict, ResolveAddresses };
export { createHostGuard, judgeHost, resolvesToPublic };
