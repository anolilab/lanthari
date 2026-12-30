import type { MixedContentKind, NotRunReason } from "@/lib/site-check/http-types";

/**
 * What a browser saw of a site, in the shape the consent, accessibility and shop rules read. The capture code fills it
 * and the rules only read it, so a rule is tested with a hand-written snapshot and no browser. A snapshot holds what the
 * page showed in memory; a finding that comes out of a rule never carries page text beyond the limits in `message.ts`.
 */

/** The choice a visitor made in the cookie banner. `gpc` sends the Global Privacy Control signal and clicks nothing. */
type ConsentState = "accept" | "gpc" | "none" | "reject";

/** When in a capture a request or a storage entry appeared. */
type CapturePhase = "after-click" | "after-reload" | "first-load";

type Party = "first" | "third";

interface CapturedRequest {
    /** True when the request was aborted before it got an answer; it is still recorded. */
    aborted: boolean;
    host: string;
    /** The page or script that caused the request, when the browser says so. */
    initiator?: string | undefined;

    /**
     * True when the request was never sent because it belongs to a frame inside the page and the capture does not load frames.
     * It is aborted too, but it says nothing about the host: the host was not contacted, and what the frame holds was not looked at.
     */
    isFrameRefused?: boolean | undefined;
    party: Party;
    phase: CapturePhase;
    /** The browser's resource type, such as `script`, `image`, `font`, `xhr` or `ping`. */
    resourceType: string;
    status?: number | undefined;
    url: string;
}

interface CapturedCookie {
    /** True for the cookies and storage entries that the consent tool itself sets to remember the choice. */
    belongsToConsentTool: boolean;
    domain: string;
    /** Expiry in seconds since 1970; undefined for a session cookie. */
    expires?: number | undefined;
    httpOnly: boolean;
    name: string;
    party: Party;
    phase: CapturePhase;
    sameSite?: "lax" | "none" | "strict" | undefined;
    secure: boolean;
    /** The value cut to 200 characters. */
    value: string;
}

interface CapturedStorageEntry {
    belongsToConsentTool: boolean;
    key: string;
    kind: "local" | "session";
    phase: CapturePhase;
    /** The value cut to 200 characters. */
    value: string;
}

interface CapturedLink {
    href: string;
    /** For a link that was hit-tested: false when something else (such as the banner) covers it. */
    isReachable?: boolean | undefined;
    text: string;
}

interface Box {
    height: number;
    width: number;
    x: number;
    y: number;
}

/** A button or a link that looks like one, with the facts the consent and accessibility rules compare. */
interface CapturedButton {
    /** The background colour as the browser computed it, for example `rgb(0, 0, 0)`. */
    background: string;
    bounds: Box;
    /** The text colour as the browser computed it. */
    color: string;
    /** The contrast ratio of text against background, when it could be computed. */
    contrast?: number | undefined;
    fontSize: number;
    fontWeight: number;
    isInViewport: boolean;
    /** `first` when the button is on the banner's first layer, `second` behind a settings button. */
    layer?: "first" | "second" | undefined;
    text: string;
}

interface CapturedToggle {
    isChecked: boolean;
    isDisabled: boolean;
    /** True when the toggle sits inside a cookie banner or a dialog, not elsewhere on the page (a language switch, a search filter). */
    isInBanner: boolean;
    kind: "checkbox" | "radio" | "switch";
    label: string;
}

interface CapturedForm {
    action: string;
    /** The field types and names, never their values. */
    fields: string[];
    method: string;
}

interface CapturedHeading {
    level: number;
    text: string;
}

interface CapturedMeta {
    content: string;
    key: string;
}

/** One consent string as found in a cookie or browser storage. It is read in the browser only and never reaches the report. */
interface CapturedTcfString {
    name: string;
    source: "cookie" | "local" | "session";
    value: string;
}

/** A front-end library and the version the running page states for it. */
interface CapturedLibrary {
    library: string;
    version: string;
}

/** The technical consent surface read on a snapshot: known CMP globals, open shadow roots, iframes, fingerprint counters and consent strings. */
interface CapturedSignals {
    cmpGlobals: string[];
    fingerprint: { audioContext: number; canvasToDataURL: number };
    iframes: number;
    shadowRoots: number;
    tcStrings: CapturedTcfString[];
}

interface PageSnapshot {
    /** True when a banner or overlay covers the viewport. */
    bannerCoversViewport: boolean;
    /**
     * True on the read after the reload of a `reject` state when the read cannot say whether the banner came back: the banner was late on the
     * first load and the search for it again was skipped because too little of the state's time was left, or a slow reload left less than the full
     * wait before the read. In the second case the banner may be in the read, and it is still not told as asked again: a banner on the page so
     * early may be one the page closes a moment later. Missing when neither holds.
     */
    isBannerSearchSkipped?: boolean | undefined;
    /**
     * True on the first read of `none` when the banner was not there at the first read, the capture waited for it and read the page again.
     * The `gpc` state looks for no banner and waits no longer than the page's load, so a banner that shows in `none` after that wait is
     * absent from `gpc` for that reason alone: the two first reads cannot be compared for the banner. Missing otherwise.
     */
    isBannerLate?: boolean | undefined;
    buttons: CapturedButton[];
    /** True when the page is a bot challenge, not the site. Nothing on it says anything about the site. */
    challengePage: boolean;
    cookies: CapturedCookie[];
    forms: CapturedForm[];
    /** Response headers with lower-case names; `set-cookie` is in `setCookie`. */
    headers: Record<string, string>;
    headings: CapturedHeading[];
    /** The page source, cut to 2 MB. */
    html: string;
    /** The front-end libraries the page states a version for (`capture/page-libraries.ts`). Only the first load has it; a snapshot made before the field existed has none. */
    libraries?: CapturedLibrary[] | undefined;
    links: CapturedLink[];
    meta: CapturedMeta[];

    /**
     * What an HTTPS page loaded over HTTP, as the browser reported it (`capture/mixed-content.ts`): scripts, frames and stylesheets it
     * blocked, images it upgraded. Only the first load has it; a snapshot made before the field existed has none.
     */
    mixedContent?: { isBlocked?: boolean | undefined; kind: MixedContentKind; url: string }[] | undefined;
    phase: CapturePhase;
    requests: CapturedRequest[];
    setCookie: string[];
    /** The technical consent surface read on the page: CMP globals, iframes, shadow roots, fingerprint counters and consent strings. Missing in snapshots made before it existed. */
    signals?: CapturedSignals | undefined;
    state: ConsentState;
    status: number;
    storage: CapturedStorageEntry[];
    /** The length of the page's rendered text (`innerText`), in characters, never the text. A snapshot made before the field existed has none. */
    textLength?: number | undefined;
    toggles: CapturedToggle[];
    /** The URL after redirects. */
    url: string;
    viewport: { height: number; width: number };
}

/** Why a consent state could not be captured. Each one makes the rules that need the state report "not tested". `truncated`: the page asked for more hosts than one guard looks up, so what it loaded after the cap is missing from the capture. */
type StateFailure = Extract<
    NotRunReason,
    | "address-not-public"
    | "address-unverified"
    | "banner-not-recognised"
    | "blocked"
    | "browser-unavailable"
    | "budget-exhausted"
    | "busy"
    | "button-missing"
    | "challenge-page"
    | "deadline"
    | "error"
    | "other-site"
    | "page-not-read"
    | "rate-limited"
    | "redirects"
    | "site-differs"
    | "start-page"
    | "timeout"
    | "too-large"
    | "truncated"
>;

type StateCapture =
    { reason: StateFailure; state: ConsentState; status: "not-tested" } | { snapshots: PageSnapshot[]; state: ConsentState; status: "captured" };

interface BannerFacts {
    /** Clicks the script counted to accept, and to reject, when it could count them. */
    acceptClicks?: number | undefined;
    /** True when the rule library recognised a banner on the start page. */
    isRecognised: boolean;
    rejectClicks?: number | undefined;
    /** The consent tool the rule library named, as it names it. */
    tool?: string | undefined;
}

/** The four states of one site. The consent rules take this as their input. */
interface ConsentCapture {
    banner: BannerFacts;
    origin: string;
    states: Record<ConsentState, StateCapture>;
}

/** The third-party hosts before and after one captured consent choice, for the report overview. */
interface ConsentStateHosts {
    after?: string[] | undefined;
    before?: string[] | undefined;
    state: ConsentState;
}

const CONSENT_STATES: ReadonlyArray<ConsentState> = ["none", "reject", "accept", "gpc"];

export type {
    BannerFacts,
    Box,
    CapturedButton,
    CapturedCookie,
    CapturedForm,
    CapturedHeading,
    CapturedLibrary,
    CapturedLink,
    CapturedMeta,
    CapturedRequest,
    CapturedSignals,
    CapturedStorageEntry,
    CapturedTcfString,
    CapturedToggle,
    CapturePhase,
    ConsentCapture,
    ConsentState,
    ConsentStateHosts,
    PageSnapshot,
    Party,
    StateCapture,
    StateFailure,
};
export { CONSENT_STATES };
