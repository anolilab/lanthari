import type {
    CapturedButton,
    CapturedCookie,
    CapturedLink,
    CapturedRequest,
    CapturedStorageEntry,
    CapturePhase,
    ConsentCapture,
    ConsentState,
    PageSnapshot,
    StateCapture,
    StateFailure,
} from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot, ORIGIN } from "@/lib/site-check/snapshot-fixture";
import type { Finding, FindingState, RuleDefinition } from "@/lib/site-check/types";
import { areaContext } from "@/lib/site-check/legal-area";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * Synthetic captures for the consent rule tests. Every host is invented and ends in `.test`; no real site's content is
 * used. `cleanSnapshots` is a site where a banner offers accept and reject and does what it says: each rule stays
 * silent on it (C06 reports its values, which are no verdict, and C14 is silent because the signal changes nothing). A test patches the
 * snapshots it cares about with `scenario`.
 */

const VENDOR_HOST = "cdn.vendor-example.test";

const button = (text: string, overrides: Partial<CapturedButton> = {}): CapturedButton => {
    return {
        background: "rgb(255, 255, 255)",
        bounds: { height: 44, width: 160, x: 100, y: 700 },
        color: "rgb(0, 0, 0)",
        contrast: 21,
        fontSize: 16,
        fontWeight: 400,
        isInViewport: true,
        layer: "first",
        text,
        ...overrides,
    };
};

const acceptButton = (overrides: Partial<CapturedButton> = {}): CapturedButton =>
    button("Alle akzeptieren", { background: "rgb(0, 100, 0)", color: "rgb(255, 255, 255)", contrast: 7.1, fontWeight: 700, ...overrides });

const rejectButton = (overrides: Partial<CapturedButton> = {}): CapturedButton =>
    button("Ablehnen", {
        background: "rgb(240, 240, 240)",
        bounds: { height: 36, width: 120, x: 280, y: 706 },
        color: "rgb(120, 120, 120)",
        contrast: 3.2,
        fontSize: 14,
        ...overrides,
    });

const request = (host: string, overrides: Partial<CapturedRequest> = {}): CapturedRequest => {
    return { aborted: false, host, party: "third", phase: "first-load", resourceType: "script", status: 200, url: `https://${host}/lib.js`, ...overrides };
};

/** A measurement request of a Google tag as it looks on the wire, with the consent signal `gcs` in the query. The ids are invented. */
const googleRequest = (gcs: string, phase: CapturePhase): CapturedRequest =>
    request("region1.google-analytics.com", {
        phase,
        resourceType: "ping",
        url: `https://region1.google-analytics.com/g/collect?v=2&tid=G-TEST000000&gtm=45je5ca1v9100000000za200&_p=1760000000000&gcd=13l3l3l2l1&npa=0&dma=0&cid=1234567890.1760000000&ul=de-de&sr=1920x1080&gcs=${gcs}&dl=https%3A%2F%2Fexample.test%2F&en=page_view`,
    });

const firstPartyRequest = (phase: CapturePhase): CapturedRequest =>
    request("example.test", { party: "first", phase, resourceType: "document", url: `${ORIGIN}/` });

const cookie = (name: string, overrides: Partial<CapturedCookie> = {}): CapturedCookie => {
    return {
        belongsToConsentTool: false,
        domain: "example.test",
        httpOnly: false,
        name,
        party: "first",
        phase: "first-load",
        secure: true,
        value: "x",
        ...overrides,
    };
};

const storageEntry = (key: string, overrides: Partial<CapturedStorageEntry> = {}): CapturedStorageEntry => {
    return { belongsToConsentTool: false, key, kind: "local", phase: "first-load", value: "x", ...overrides };
};

const legalLinks = (isReachable: boolean): CapturedLink[] => [
    { href: `${ORIGIN}/impressum`, isReachable, text: "Impressum" },
    { href: `${ORIGIN}/datenschutz`, isReachable, text: "Datenschutz" },
];

const WITHDRAWAL_LINK = { href: `${ORIGIN}/cookies`, text: "Cookie-Einstellungen" };

/** A quiet page of one state and phase, with only its own first-party request. */
const quietSnapshot = (state: ConsentState, phase: CapturePhase, overrides: Partial<PageSnapshot> = {}): PageSnapshot =>
    makeSnapshot({ phase, requests: [firstPartyRequest(phase)], state, ...overrides });

const bannerSnapshot = (state: ConsentState, phase: CapturePhase, overrides: Partial<PageSnapshot> = {}): PageSnapshot =>
    quietSnapshot(state, phase, { bannerCoversViewport: true, buttons: [acceptButton(), rejectButton()], links: legalLinks(true), ...overrides });

type Snapshots = Record<ConsentState, PageSnapshot[]>;

const cleanSnapshots = (): Snapshots => {
    return {
        accept: [
            bannerSnapshot("accept", "first-load"),
            quietSnapshot("accept", "after-click", { links: [WITHDRAWAL_LINK] }),
            quietSnapshot("accept", "after-reload", { links: [WITHDRAWAL_LINK] }),
        ],
        gpc: [bannerSnapshot("gpc", "first-load"), quietSnapshot("gpc", "after-reload")],
        none: [bannerSnapshot("none", "first-load"), bannerSnapshot("none", "after-reload")],
        reject: [bannerSnapshot("reject", "first-load"), quietSnapshot("reject", "after-click"), quietSnapshot("reject", "after-reload")],
    };
};

type Patch = readonly [ConsentState, CapturePhase, Partial<PageSnapshot>];

const toCapture = (snapshots: Snapshots, overrides: Partial<ConsentCapture> = {}): ConsentCapture =>
    makeCapture({
        states: {
            accept: captured("accept", snapshots.accept),
            gpc: captured("gpc", snapshots.gpc),
            none: captured("none", snapshots.none),
            reject: captured("reject", snapshots.reject),
        },
        ...overrides,
    });

/** The clean site with some snapshots changed: each patch merges into the snapshot of that state and phase. */
const scenario = (patches: ReadonlyArray<Patch> = [], overrides: Partial<ConsentCapture> = {}): ConsentCapture => {
    const clean = cleanSnapshots();
    const patched = (state: ConsentState): PageSnapshot[] =>
        clean[state].map((snapshot) => {
            let merged = snapshot;

            for (const [patchState, phase, change] of patches) {
                if (patchState === state && phase === snapshot.phase) {
                    merged = { ...merged, ...change };
                }
            }

            return merged;
        });

    return toCapture({ accept: patched("accept"), gpc: patched("gpc"), none: patched("none"), reject: patched("reject") }, overrides);
};

const failed = (state: ConsentState, reason: StateFailure): StateCapture => {
    return { reason, state, status: "not-tested" };
};

/** A capture of the clean site in which one state could not be captured. */
const withFailedState = (state: ConsentState, reason: StateFailure): ConsentCapture => {
    const capture = scenario();

    return { ...capture, states: { ...capture.states, [state]: failed(state, reason) } };
};

const NOT_RUN: ReadonlySet<FindingState> = new Set(["not-applicable", "not-tested"]);

/** The rule run as the engine runs it: an area-only rule in its own area with its country's flag on, any other rule as it always runs. */
const runOwn = (rule: RuleDefinition<ConsentCapture>, capture: ConsentCapture): Finding[] =>
    runRules([rule], capture, areaContext({ area: rule.onlyIn?.[0], areaRules: rule.onlyIn }));

/** The results of a rule that say something about the site, not that the check did not run. */
const findingsOf = (rule: RuleDefinition<ConsentCapture>, capture: ConsentCapture): Finding[] =>
    runOwn(rule, capture).filter((finding) => !NOT_RUN.has(finding.state));

/** The rules whose whole result is that something was not looked at: they report `not-tested` on purpose, with their own text. */
const REACH_RULES: ReadonlySet<string> = new Set(["consent-frame-not-loaded"]);

/** What a rule reports on a capture: its findings, and for a rule of `REACH_RULES` its notes on what was not looked at. */
const reportedBy = (rule: RuleDefinition<ConsentCapture>, capture: ConsentCapture): Finding[] =>
    REACH_RULES.has(rule.id) ? runOwn(rule, capture) : findingsOf(rule, capture);

/** The rule run on the capture with its evaluator replaced by one that finds nothing: what a missing fix looks like. */
const withoutEvaluator = (rule: RuleDefinition<ConsentCapture>): RuleDefinition<ConsentCapture> => {
    return { ...rule, evaluate: () => [] };
};

const everyState = (change: Partial<PageSnapshot>): ReadonlyArray<Patch> => CONSENT_STATES.map((state) => [state, "after-reload", change] as const);

/** A TCF v2 Core String that records consent for purposes 1 and 3 and vendors 2 and 4, written by the test encoder. */
const TCF_WITH_CONSENT = "CEAAAABEAAAABAqADBAABkEgAKAAAAAAAAAAAClA";

const signalsWith = (overrides: Partial<NonNullable<PageSnapshot["signals"]>> = {}): NonNullable<PageSnapshot["signals"]> => ({
    cmpGlobals: ["__tcfapi"],
    fingerprint: { audioContext: 0, canvasToDataURL: 0 },
    iframes: 1,
    shadowRoots: 2,
    tcStrings: [{ name: "euconsent-v2", source: "cookie", value: TCF_WITH_CONSENT }],
    ...overrides,
});

/** A positive and a negative capture for each rule, by rule id. The negative is the clean site unless the rule always reports. */
const CASES: Record<string, { negative: ConsentCapture; positive: ConsentCapture }> = {
    "consent-added-without-click": {
        negative: scenario(),
        positive: scenario([
            [
                "none",
                "after-reload",
                { requests: [firstPartyRequest("after-reload"), request("beacon.vendor-example.test", { phase: "after-reload", resourceType: "ping" })] },
            ],
        ]),
    },
    "consent-asked-again-after-reject": {
        negative: scenario(),
        positive: scenario([["reject", "after-reload", { bannerCoversViewport: true, buttons: [acceptButton(), rejectButton()] }]]),
    },
    "consent-button-values": { negative: withFailedState("reject", "button-missing"), positive: scenario() },
    "consent-choice-changes-nothing": {
        negative: scenario(),
        positive: scenario(everyState({ requests: [firstPartyRequest("after-reload"), request(VENDOR_HOST, { phase: "after-reload" })] })),
    },
    "consent-cookie-lifetime": {
        negative: scenario([["accept", "after-click", { cookies: [cookie("consent", { belongsToConsentTool: true, phase: "after-click", value: "all" })] }]]),
        positive: scenario([
            [
                "accept",
                "after-click",
                {
                    cookies: [
                        cookie("consent_id", {
                            belongsToConsentTool: true,
                            expires: 1_900_000_000,
                            phase: "after-click",
                            value: "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c",
                        }),
                    ],
                },
            ],
        ]),
    },
    "consent-frame-not-loaded": {
        negative: scenario(),
        positive: scenario([
            ["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST, { aborted: true, isFrameRefused: true })] }],
        ]),
    },
    "consent-google-consent-after-reject": {
        negative: scenario([["reject", "after-click", { requests: [firstPartyRequest("after-click"), googleRequest("G100", "after-click")] }]]),
        positive: scenario([["reject", "after-click", { requests: [firstPartyRequest("after-click"), googleRequest("G111", "after-click")] }]]),
    },
    "consent-google-consent-denied-after-reject": {
        negative: scenario([["reject", "after-click", { requests: [firstPartyRequest("after-click"), googleRequest("G111", "after-click")] }]]),
        positive: scenario([["reject", "after-click", { requests: [firstPartyRequest("after-click"), googleRequest("G100", "after-click")] }]]),
    },
    "consent-google-consent-mode-before-choice": {
        negative: scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), googleRequest("G111", "first-load")] }]]),
        positive: scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), googleRequest("G100", "first-load")] }]]),
    },
    "consent-gpc-signal": {
        negative: withFailedState("gpc", "timeout"),
        positive: scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]]),
    },
    "consent-legal-links-covered": { negative: scenario(), positive: scenario([["none", "first-load", { links: legalLinks(false) }]]) },
    "consent-pre-ticked-toggle": {
        negative: scenario([
            ["none", "first-load", { toggles: [{ isChecked: false, isDisabled: false, isInBanner: true, kind: "switch", label: "Statistik" }] }],
        ]),
        positive: scenario([
            ["none", "first-load", { toggles: [{ isChecked: true, isDisabled: false, isInBanner: true, kind: "switch", label: "Statistik" }] }],
        ]),
    },
    "consent-reject-first-layer": {
        negative: scenario(),
        positive: scenario([["none", "first-load", { buttons: [acceptButton(), button("Einstellungen"), rejectButton({ layer: "second" })] }]], {
            banner: { acceptClicks: 1, isRecognised: true, rejectClicks: 3, tool: "test-banner" },
        }),
    },
    "consent-reject-label": {
        negative: scenario(),
        positive: scenario([["none", "first-load", { buttons: [acceptButton(), button("Einstellungen oder Ablehnen")] }]]),
    },
    "consent-services-vs-hosts": {
        negative: scenario(),
        positive: scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]]),
    },
    "consent-storage-before-click": {
        negative: scenario(),
        positive: scenario([
            ["none", "first-load", { cookies: [cookie("_trk", { domain: ".vendor-example.test", party: "third", value: "a1b2c3d4e5f6a7b8c9d0" })] }],
        ]),
    },
    "consent-third-party-before-click": {
        negative: scenario(),
        positive: scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]]),
    },
    "consent-withdrawal-control": {
        negative: scenario(),
        positive: scenario([
            ["accept", "after-click", { links: [] }],
            ["accept", "after-reload", { links: [] }],
        ]),
    },
    "consent-tcf-consent-before-choice": {
        negative: scenario(),
        positive: scenario([["none", "first-load", { signals: signalsWith() }]]),
    },
    "consent-tcf-consent-after-reject": {
        negative: scenario(),
        positive: scenario([["reject", "after-reload", { signals: signalsWith() }]]),
    },
    "consent-fingerprinting-before-choice": {
        negative: scenario(),
        positive: scenario([["none", "first-load", { signals: signalsWith({ fingerprint: { audioContext: 1, canvasToDataURL: 2 } }) }]]),
    },
};

/** An Austrian rule reads the same capture as its German counterpart and finds the same thing, so it takes the same two captures. */
const COUNTERPARTS: Record<string, string> = {
    "consent-added-without-click-at": "consent-added-without-click",
    "consent-reject-first-layer-at": "consent-reject-first-layer",
    "consent-storage-before-choice-at": "consent-storage-before-click",
    "consent-third-party-before-choice-at": "consent-third-party-before-click",
};

/** The Swiss rules read the same capture, a start page that contacts a third-party host before any click and says nothing about it. */
const SWISS_POSITIVE = scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]]);

CASES["consent-information-and-refusal-ch"] = { negative: scenario(), positive: SWISS_POSITIVE };
CASES["consent-high-risk-question-ch"] = { negative: scenario(), positive: SWISS_POSITIVE };

for (const [id, german] of Object.entries(COUNTERPARTS)) {
    const own = CASES[german];

    if (own !== undefined) {
        CASES[id] = own;
    }
}

export {
    acceptButton,
    bannerSnapshot,
    button,
    CASES,
    cleanSnapshots,
    COUNTERPARTS,
    cookie,
    everyState,
    failed,
    findingsOf,
    firstPartyRequest,
    googleRequest,
    legalLinks,
    quietSnapshot,
    rejectButton,
    reportedBy,
    request,
    runOwn,
    scenario,
    storageEntry,
    toCapture,
    VENDOR_HOST,
    withFailedState,
    withoutEvaluator,
};
