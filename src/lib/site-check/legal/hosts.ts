/**
 * Which hosts belong to which service, for the comparison of a privacy policy with the hosts a browser measured. Every
 * entry has a `source`, the vendor's own documentation page that names the host, read on the date in `readOn`. An entry
 * whose source does not name the host itself is `unconfirmed` and is shown as "possibly". Do not add an entry without
 * a source. A host that is not here is not guessed at. New services go in `vendors/registry.ts` with `policyNames`; only the
 * first seven services are listed here by hand.
 */

import { vendorRegistry } from "@/lib/site-check/vendors/registry";

interface ServiceEntry {
    /** `confirmed` when the source names the host; `unconfirmed` when it is an inference. */
    confidence: "confirmed" | "unconfirmed";
    /** Host names, lower case. A host matches itself and its subdomains. */
    hosts: string[];
    /**
     * Words a privacy policy may use for the service that also stand for something else in a policy: the name of a platform in a
     * sentence about a profile on it ("Facebook", "Meta Platforms"). They show that a policy names the service only where the
     * browser loaded its host. They never show it where the host was not seen: a policy that mentions a social network does not
     * thereby name its tracking pixel.
     */
    looseNames?: string[];
    /** The name as a visitor knows the service. */
    name: string;
    /** Words a privacy policy uses for this service, lower case. */
    policyNames: string[];
    /** The date the source was read, as YYYY-MM-DD. */
    readOn: string;
    /** The vendor's documentation page that names the host. */
    source: string;
}

const READ_ON = "2026-11-28";

const FIRST_SERVICES: ReadonlyArray<ServiceEntry> = [
    {
        confidence: "confirmed",
        hosts: ["fonts.googleapis.com"],
        name: "Google Fonts",
        policyNames: ["google fonts", "google web fonts", "fonts.googleapis.com"],
        readOn: READ_ON,
        source: "https://developers.google.com/fonts/docs/getting_started",
    },
    {
        confidence: "confirmed",
        hosts: ["www.googletagmanager.com"],
        name: "Google Tag Manager",
        policyNames: ["tag manager", "googletagmanager"],
        readOn: READ_ON,
        source: "https://support.google.com/tagmanager/answer/14847097",
    },
    {
        confidence: "confirmed",
        hosts: ["maps.googleapis.com"],
        name: "Google Maps",
        policyNames: ["google maps", "maps api", "maps.googleapis.com"],
        readOn: READ_ON,
        source: "https://developers.google.com/maps/documentation/javascript/load-maps-js-api",
    },
    {
        confidence: "confirmed",
        hosts: ["www.youtube.com", "www.youtube-nocookie.com"],
        name: "YouTube",
        policyNames: ["youtube"],
        readOn: READ_ON,
        source: "https://support.google.com/youtube/answer/171780",
    },
    {
        confidence: "confirmed",
        hosts: ["js.stripe.com"],
        name: "Stripe",
        policyNames: ["stripe"],
        readOn: READ_ON,
        source: "https://docs.stripe.com/js/including",
    },
    {
        confidence: "confirmed",
        hosts: ["connect.facebook.net"],
        looseNames: ["meta platforms", "facebook"],
        name: "Meta Pixel",
        policyNames: ["meta pixel", "meta-pixel", "facebook pixel", "facebook-pixel", "facebook custom audience", "meta custom audience"],
        readOn: READ_ON,
        source: "https://developers.facebook.com/docs/meta-pixel/get-started",
    },
    {
        confidence: "confirmed",
        hosts: ["www.paypal.com"],
        name: "PayPal",
        policyNames: ["paypal"],
        readOn: READ_ON,
        source: "https://developer.paypal.com/sdk/js/",
    },
];

/** `*.example.test` is listed as `example.test`: this table matches a host and its subdomains alike. */
const WILDCARD = /^\*\./u;

/**
 * The vendors of the registry that have policy names. The first entries above stay as they are; every entry added since is
 * written once, in `vendors/registry.ts`, with its host, its vendor page and the words a policy uses.
 */
const fromRegistry: ServiceEntry[] = vendorRegistry.flatMap((entry) =>
    entry.policyNames === undefined
        ? []
        : [
              {
                  confidence: entry.confidence,
                  hosts: entry.hosts.map((host) => host.replace(WILDCARD, "")),
                  name: entry.vendor,
                  policyNames: entry.policyNames,
                  readOn: entry.source.readOn,
                  source: entry.source.url,
              },
          ],
);

const SERVICES: ReadonlyArray<ServiceEntry> = [...FIRST_SERVICES, ...fromRegistry];

/** A host as the table compares it: lower case, no port, no trailing dot. */
const PORT = /:\d+$/;
const TRAILING_DOT = /\.$/;

const normalizeHost = (host: string): string => host.trim().toLowerCase().replace(PORT, "").replace(TRAILING_DOT, "");

const isHostOf = (host: string, entryHost: string): boolean => host === entryHost || host.endsWith(`.${entryHost}`);

/** The services whose hosts appear in the list, each once, in the order of the table. */
const servicesSeen = (hosts: ReadonlyArray<string>, table: ReadonlyArray<ServiceEntry> = SERVICES): ServiceEntry[] => {
    const seen = hosts.map((host) => normalizeHost(host));

    return table.filter((entry) => entry.hosts.some((entryHost) => seen.some((host) => isHostOf(host, entryHost))));
};

export type { ServiceEntry };
export { normalizeHost, SERVICES, servicesSeen };
