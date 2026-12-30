import type { ConsentState, ConsentStateHosts } from "@/lib/site-check/snapshot";
import type { VendorRole } from "@/lib/site-check/vendors/registry";
import { lookupHost } from "@/lib/site-check/vendors/registry";

/**
 * The third-party hosts the start page called before any click in the cookie banner, put under the service behind each one
 * where the vendor registry knows it. It is what the browser measured, shown as an overview: a host the registry does not know
 * is listed as it is and is never a finding, because the registry is short on purpose.
 */

const MAX_KNOWN = 40;
const MAX_UNKNOWN = 40;
const MAX_HOST = 253;
const MAX_HOSTS_PER_SERVICE = 20;

interface ReportedService {
    /** The hosts of this service the page called, sorted, each once. */
    hosts: string[];
    name: string;
    role: VendorRole;
}

interface ReportedServices {
    /** Hosts of embedded frames (a video, a map, a widget) the page asked for and the check did not load, sorted, each once; at most 40. */
    framed: string[];
    /** The services the registry knows, by name; at most 40. */
    known: ReportedService[];
    /** False when the browser step did not run or the start page was not captured: the lists are then empty and say nothing. */
    measured: boolean;
    /** How many unknown hosts were left out of `unknown` by its limit. Only when there were any. */
    moreUnknown?: number;
    /** Hosts the registry does not know, sorted, each once; at most 40. */
    unknown: string[];
}

/** What the start page called before and after one consent choice: the settled state after the reload (or the click when no reload was captured). */
interface ReportedConsentState {
    after: ReportedServices;
    before: ReportedServices;
    state: ConsentState;
}

const byText = (left: string, right: string): number => left.localeCompare(right, "en");

/** The overview for the hosts of `startPageHosts` and the frames of `startPageFrameHosts`; `undefined` hosts mean they were not measured. */
const servicesOf = (hosts: ReadonlyArray<string> | undefined, frameHosts: ReadonlyArray<string> = []): ReportedServices => {
    if (hosts === undefined) {
        return { framed: [], known: [], measured: false, unknown: [] };
    }

    const byName = new Map<string, { hosts: Set<string>; role: VendorRole }>();
    const unknown = new Set<string>();

    for (const host of hosts) {
        const clipped = host.slice(0, MAX_HOST);
        const vendor = lookupHost(clipped);

        if (vendor === undefined) {
            unknown.add(clipped);
        } else {
            const entry = byName.get(vendor.vendor) ?? { hosts: new Set<string>(), role: vendor.role };

            entry.hosts.add(clipped);
            byName.set(vendor.vendor, entry);
        }
    }

    const unknownSorted = [...unknown].sort(byText);

    return {
        framed: [...new Set(frameHosts.map((host) => host.slice(0, MAX_HOST)))].sort(byText).slice(0, MAX_UNKNOWN),
        known: [...byName.entries()]
            .sort(([left], [right]) => byText(left, right))
            .slice(0, MAX_KNOWN)
            .map(([name, entry]) => ({ hosts: [...entry.hosts].sort(byText).slice(0, MAX_HOSTS_PER_SERVICE), name, role: entry.role })),
        measured: true,
        ...(unknownSorted.length > MAX_UNKNOWN && { moreUnknown: unknownSorted.length - MAX_UNKNOWN }),
        unknown: unknownSorted.slice(0, MAX_UNKNOWN),
    };
};

/** The before/after overview of the consent states the browser captured, in a fixed order. A side without hosts is unmeasured. */
const consentStatesOf = (states: ReadonlyArray<ConsentStateHosts>): ReportedConsentState[] =>
    states.map((entry) => {
        return { after: servicesOf(entry.after), before: servicesOf(entry.before), state: entry.state };
    });

export type { ReportedConsentState, ReportedService, ReportedServices };
export { consentStatesOf, servicesOf };
