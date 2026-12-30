import type { CapturedRequest } from "@/lib/site-check/snapshot";

/**
 * The consent signal a Google tag sends with its measurement requests: the `gcs` parameter. Its format is `G1` followed by
 * one digit for ad storage and one for analytics storage, each `1` (granted), `0` (denied) or `-` (not set). Google documents
 * that `gcs` carries `ad_storage` and `analytics_storage`, and shows `G100` and `G110` as denied analytics storage, but not the
 * format; the reading of the digits comes from observed behaviour (see the basis of the rules). Only the value of `gcs`
 * is read and kept, never the rest of the query, which can hold identifiers.
 */

/** Hosts whose requests belong to Google's measurement and advertising tags. */
const GOOGLE_SUFFIXES = ["analytics.google.com", "doubleclick.net", "google-analytics.com", "googleadservices.com", "googletagmanager.com"];
/** On `google.com` only these paths are measurement; the rest of the domain is search and other products. */
const GOOGLE_COM_PATHS = ["/ccm/", "/g/collect", "/pagead/"];
const GCS = /^G1([01-])([01-])$/;

type Storage = "denied" | "granted" | "unset";

interface GoogleSignal {
    ad: Storage;
    analytics: Storage;
    /** The value as sent, for example `G100`. */
    gcs: string;
    host: string;
}

const storageOf = (digit: string | undefined): Storage => {
    if (digit === "1") {
        return "granted";
    }

    return digit === "0" ? "denied" : "unset";
};

const isGoogleMeasurement = (url: URL): boolean => {
    const host = url.hostname.toLowerCase();

    if (host === "google.com" || host.endsWith(".google.com")) {
        return GOOGLE_COM_PATHS.some((path) => url.pathname.startsWith(path));
    }

    return GOOGLE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
};

/** The signals of the requests to Google measurement hosts that carry a readable `gcs`. A request that was aborted never reached the host and is left out. */
const googleSignals = (requests: ReadonlyArray<CapturedRequest>): GoogleSignal[] =>
    requests.flatMap((request): GoogleSignal[] => {
        if (request.aborted || !URL.canParse(request.url)) {
            return [];
        }

        const url = new URL(request.url);
        const gcs = url.searchParams.get("gcs") ?? "";
        const match = GCS.exec(gcs);

        return match !== null && isGoogleMeasurement(url)
            ? [{ ad: storageOf(match[1]), analytics: storageOf(match[2]), gcs, host: url.hostname.toLowerCase() }]
            : [];
    });

/** True when the signal says that ad or analytics storage is granted. */
const isGranting = (signal: GoogleSignal): boolean => signal.ad === "granted" || signal.analytics === "granted";

/** True when the signal says that both are denied. */
const isDenying = (signal: GoogleSignal): boolean => signal.ad === "denied" && signal.analytics === "denied";

export type { GoogleSignal };
export { googleSignals, isDenying, isGranting };
