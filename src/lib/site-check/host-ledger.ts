import { AsyncLocalStorage } from "node:async_hooks";

import registrableDomain from "@/lib/public-url/domain";

/**
 * What one check owes the sites it reads: a site that asked to be left alone (a 429, or a 503 with `Retry-After`), or whose start page redirects in a
 * circle or to another site, is not asked again for the rest of the check, whichever step wants to (the page loader, the browsers, the link check, the shop pages). The
 * engine makes one ledger for each check and puts the check in it (`withHostLedger`), the same way it makes a timeline: a step reads the ledger it runs
 * in and needs no parameter for it. Outside a check a fetcher makes a ledger of its own, which is the same rule for what that fetcher asks.
 *
 * A site is a host name with and without `www.`, as everywhere in the check.
 */

type StopReason = "other-site" | "rate-limited" | "redirects";

interface HostLedger {
    /** The site of the address asked to be left alone, or its start page loops: nothing more goes out to it, from any step. The first reason stays. */
    stop: (url: string, reason: StopReason, leadsTo?: string) => void;
    /** For a site stopped as `other-site`: the host name its start page led to, so a later request that is turned away can name it. */
    leadsTo: (url: string) => string | undefined;
    /** Why the site of the address is not asked again by anything, or undefined when it may be. */
    stopped: (url: string) => StopReason | undefined;
    /** A page of the site sent the browser back to itself again and again: no browser opens the site again. The page loader still reads it, since its answer is a page. */
    loop: (url: string) => void;
    /** Why no browser step opens the site: it is stopped for everyone, or a page of it sends the browser round in a circle (`redirects`). */
    browserStopped: (url: string) => StopReason | undefined;
}

const siteOf = (url: string): string => (URL.canParse(url) ? registrableDomain(new URL(url).hostname) : "");

const createHostLedger = (): HostLedger => {
    const stops = new Map<string, StopReason>();
    const loops = new Set<string>();
    const hosts = new Map<string, string>();

    return {
        browserStopped: (url) => stops.get(siteOf(url)) ?? (loops.has(siteOf(url)) ? "redirects" : undefined),
        loop: (url) => {
            loops.add(siteOf(url));
        },
        leadsTo: (url) => hosts.get(siteOf(url)),
        stop: (url, reason, leadsTo) => {
            const site = siteOf(url);

            if (!stops.has(site)) {
                stops.set(site, reason);

                if (leadsTo !== undefined) {
                    hosts.set(site, leadsTo);
                }
            }
        },
        stopped: (url) => stops.get(siteOf(url)),
    };
};

const store = new AsyncLocalStorage<HostLedger>();

/** Runs a check with a ledger of its own. */
const withHostLedger = async <T>(run: () => Promise<T>): Promise<T> => store.run(createHostLedger(), run);

/** The ledger of the check this runs in, or undefined outside one. */
const hostLedger = (): HostLedger | undefined => store.getStore();

export type { HostLedger, StopReason };
export { createHostLedger, hostLedger, withHostLedger };
