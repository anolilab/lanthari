import type { HttpScan, NotRunReason } from "@/lib/site-check/http-types";
import type { LegalArea } from "@/lib/site-check/legal-area";

/** What the imprint, privacy and commercial-communication rules look at. */
interface LegalInput {
    /** The site's legal area, for the rules that read a postcode: five digits in Germany, four in Austria and Switzerland. Missing means Germany. */
    area?: LegalArea | undefined;
    /**
     * The third-party hosts a browser measured while the start page loaded, as the consent capture supplies them. Missing
     * when the start page was not captured: the rules that need it then report `hostsReason`. An empty list means none were seen.
     */
    hosts?: ReadonlyArray<string> | undefined;
    /** Why `hosts` is missing: the reason the capture of the start page gave. Without it a missing list means no browser ran (`browser-unavailable`). */
    hostsReason?: NotRunReason | undefined;
    http: HttpScan;
}

// eslint-disable-next-line import/prefer-default-export -- the type is imported by name in every legal rule
export type { LegalInput };
