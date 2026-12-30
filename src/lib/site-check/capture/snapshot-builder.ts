import { isChallengePage } from "@/lib/site-check/capture/challenge";
import type { RawFacts } from "@/lib/site-check/capture/collect";
import { buttonColours } from "@/lib/site-check/capture/colour";
import { partyOfHost } from "@/lib/site-check/capture/party";
import { isConsentToolName } from "@/lib/site-check/data/consent-tool-storage";
import type { CapturedCookie, CapturedRequest, CapturedSignals, CapturePhase, ConsentState, PageSnapshot } from "@/lib/site-check/snapshot";

/** Turns what the page and the browser reported into a `PageSnapshot`. Pure: no browser, so a test feeds it by hand. */

const MAX_VALUE = 200;
/** The page source is cut to 2 MB (counted in characters, which is the same for the ASCII that markup mostly is). */
const MAX_HTML = 2 * 1024 * 1024;

/** A cookie as the browser's cookie jar reports it. */
interface BrowserCookie {
    domain: string;
    /** Seconds since 1970, or -1 for a session cookie. */
    expires: number;
    httpOnly: boolean;
    name: string;
    sameSite: "Lax" | "None" | "Strict";
    secure: boolean;
    value: string;
}

interface StorageEntry {
    key: string;
    kind: "local" | "session";
    value: string;
}

interface DocumentFacts {
    headers: Record<string, string>;
    setCookie: string[];
    status: number;
}

interface SnapshotInput {
    cookies: ReadonlyArray<BrowserCookie>;
    document: DocumentFacts;
    facts: RawFacts;
    html: string;
    phase: CapturePhase;
    requests: CapturedRequest[];
    signals?: CapturedSignals | undefined;
    /** The registrable domain of the address the capture was asked for. */
    site: string;
    state: ConsentState;
    storage: ReadonlyArray<StorageEntry>;
    url: string;
}

const SAME_SITE = { Lax: "lax", None: "none", Strict: "strict" } as const;

const cookieOf = (cookie: BrowserCookie, site: string, phase: CapturePhase): CapturedCookie => {
    return {
        belongsToConsentTool: isConsentToolName(cookie.name),
        domain: cookie.domain,
        ...(cookie.expires > 0 && { expires: cookie.expires }),
        httpOnly: cookie.httpOnly,
        name: cookie.name,
        party: partyOfHost(cookie.domain, site),
        phase,
        sameSite: SAME_SITE[cookie.sameSite],
        secure: cookie.secure,
        value: cookie.value.slice(0, MAX_VALUE),
    };
};

const buildSnapshot = (input: SnapshotInput): PageSnapshot => {
    const { cookies, document, facts, phase, state } = input;

    return {
        bannerCoversViewport: facts.bannerCoversViewport,
        buttons: facts.buttons.map((button) => {
            const { backgroundLayers, ...rest } = button;

            return { ...rest, ...buttonColours(button.color, backgroundLayers) };
        }),
        challengePage: isChallengePage({
            hasMarker: facts.hasChallengeMarker,
            headers: document.headers,
            status: document.status,
            textLength: facts.textLength,
            title: facts.title,
        }),
        cookies: cookies.map((cookie) => cookieOf(cookie, input.site, phase)),
        forms: facts.forms,
        headers: document.headers,
        headings: facts.headings,
        html: input.html.slice(0, MAX_HTML),
        links: facts.links,
        meta: facts.meta,
        phase,
        requests: input.requests,
        setCookie: document.setCookie,
        ...(input.signals !== undefined && { signals: input.signals }),
        state,
        status: document.status,
        storage: input.storage.map((entry) => {
            return { belongsToConsentTool: isConsentToolName(entry.key), key: entry.key, kind: entry.kind, phase, value: entry.value.slice(0, MAX_VALUE) };
        }),
        textLength: facts.textLength,
        toggles: facts.toggles,
        url: input.url,
        viewport: facts.viewport,
    };
};

export type { BrowserCookie, DocumentFacts, SnapshotInput, StorageEntry };
export { buildSnapshot, MAX_HTML };
