import { isBannerShown } from "@/lib/site-check/capture/banner-shown";
import { isFunctionalStorageName } from "@/lib/site-check/data/functional-storage";
import { GUIDANCE, READ_ON } from "@/lib/site-check/rules/consent/notice";
import pageText from "@/lib/site-check/rules/consent/page-text";
import type {
    CapturedButton,
    CapturedCookie,
    CapturedRequest,
    CapturedStorageEntry,
    CapturePhase,
    ConsentCapture,
    ConsentState,
    ConsentStateHosts,
    PageSnapshot,
} from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import type { Basis, MessageValues, RuleResult } from "@/lib/site-check/types";

/**
 * What the consent rules have in common: the sources they cite, the steps they feed, how a rule that could not run is
 * reported, and small readers over a `ConsentCapture`. The rules are pure functions of the capture and never read a
 * clock, so a date in a result is the one the browser reported.
 *
 * Findings carry names, hosts and addresses as evidence. A cookie or storage value never leaves the capture: only
 * whether it is shaped like an identifier.
 */

const STEP = {
    beforeClick: "consent-before-click",
    choiceDesign: "consent-choice-design",
    informationCh: "consent-information-ch",
    policyMatch: "consent-policy-match",
    signals: "consent-signals",
    withdrawal: "consent-withdrawal",
} as const;

const DSK_URL = "https://www.datenschutzkonferenz-online.de/media/oh/OH_Digitale_Dienste.pdf";

/** The DSK guidance on digital services, version 1.2, read on the date above. */
const dsk = (reference: string): Basis => {
    return { kind: "guidance", readOn: READ_ON, reference: `DSK, ${GUIDANCE}, ${reference}`, url: DSK_URL };
};

const tdddg = (reference: string): Basis => {
    return { kind: "statute", readOn: READ_ON, reference: `TDDDG ${reference}`, url: "https://www.gesetze-im-internet.de/ttdsg/__25.html" };
};

const dsgvo = (reference: string): Basis => {
    return { kind: "statute", readOn: READ_ON, reference: `DSGVO ${reference}`, url: "https://publications.europa.eu/resource/celex/02016R0679-20160504" };
};

const planet49: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "EuGH C-673/17 (Planet49), Urteil vom 1.10.2019, Tenor Nr. 1",
    url: "https://publications.europa.eu/resource/celex/62017CJ0673",
};

/** The 2021 original of the DSK guidance, the only version that speaks to the re-asking of a visitor who refused. */
const dskTelemedien2021: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference:
        "DSK, Orientierungshilfe Telemedien ab 1.12.2021 (Original vom 20.12.2021), S. 31. Der Satz zur erneuten Abfrage steht nur in dieser Fassung und fehlt in den Fassungen 1.1 und 1.2. Kein Zeitraum in einer Fassung",
    referenceEn:
        "DSK (German Data Protection Conference), guidance on telemedia of 1 December 2021 (original of 20 December 2021), p. 31. The sentence on asking again appears only in this version and is missing from versions 1.1 and 1.2. No period is named in any version",
    url: "https://www.datenschutzkonferenz-online.de/media/oh/20211220_oh_telemedien.pdf",
};

/** What could not be tested, and why. The reason code is one of `NotRunReason`; the report words it. */
const notTested = (capture: ConsentCapture, reason: string): RuleResult[] => {
    const values: MessageValues = { reason };

    if (reason === "banner-not-recognised") {
        values.reasonId = reason;
    }

    if (capture.banner.tool !== undefined) {
        values.consentTool = capture.banner.tool;
    }

    return [{ state: "not-tested", values }];
};

/** The snapshots of a state that say something about the site. A state that was not captured has none, and so has one that only met a bot challenge. */
const snapshotsOf = (capture: ConsentCapture, state: ConsentState): PageSnapshot[] => {
    const entry = capture.states[state];

    return entry.status === "captured" ? entry.snapshots.filter((snapshot) => !snapshot.challengePage) : [];
};

const inPhase = (capture: ConsentCapture, state: ConsentState, phase: CapturePhase): PageSnapshot[] =>
    snapshotsOf(capture, state).filter((snapshot) => snapshot.phase === phase);

const requestsOf = (capture: ConsentCapture, state: ConsentState, phase: CapturePhase): CapturedRequest[] =>
    snapshotsOf(capture, state)
        .flatMap((snapshot) => snapshot.requests)
        .filter((request) => request.phase === phase);

const cookiesOf = (capture: ConsentCapture, state: ConsentState, phase: CapturePhase): CapturedCookie[] =>
    snapshotsOf(capture, state)
        .flatMap((snapshot) => snapshot.cookies)
        .filter((cookie) => cookie.phase === phase);

/** The storage entries of a state and phase, without those a framework writes only for the page to work (`data/functional-storage.ts`). */
const storageOf = (capture: ConsentCapture, state: ConsentState, phase: CapturePhase): CapturedStorageEntry[] =>
    snapshotsOf(capture, state)
        .flatMap((snapshot) => snapshot.storage)
        .filter((entry) => entry.phase === phase && !isFunctionalStorageName(entry.key));

/** The items with the first of each key kept, in their order. */
const uniqueBy = <T>(items: ReadonlyArray<T>, key: (item: T) => string): T[] => {
    const seen = new Set<string>();

    return items.filter((item) => {
        const id = key(item);

        if (seen.has(id)) {
            return false;
        }

        seen.add(id);

        return true;
    });
};

interface Needs {
    /** True for a rule that reads the banner: it cannot run when the banner was not recognised. */
    banner?: boolean;
    /** True for a rule that reads the banner's buttons: it cannot run when the banner was recognised but not read (`readBannerButtons`), and is given the buttons it was read from. */
    bannerRead?: boolean;
    /** Snapshots that must exist, as a state and a phase. */
    phases?: ReadonlyArray<readonly [ConsentState, CapturePhase]>;
    /** States that must have been captured. */
    states: ReadonlyArray<ConsentState>;
}

/**
 * The reason a rule cannot run on this capture, or undefined when it can. Each state comes first, in the order given: a
 * state that failed gives its own reason, which also explains a banner that was not seen. Then the banner. A state or
 * phase that came back without a usable snapshot (a bot challenge, a missing reload) has no reason code of its own and
 * reports `unknown`.
 */
const unmet = (capture: ConsentCapture, needs: Needs): string | undefined => {
    for (const state of needs.states) {
        const entry = capture.states[state];

        if (entry.status === "not-tested") {
            return entry.reason;
        }

        if (snapshotsOf(capture, state).length === 0) {
            return "unknown";
        }
    }

    if (needs.banner === true && !capture.banner.isRecognised) {
        return "banner-not-recognised";
    }

    if (needs.phases?.some(([state, phase]) => inPhase(capture, state, phase).length === 0) === true) {
        return "unknown";
    }

    return needs.bannerRead === true && readBannerButtons(capture) === undefined ? "button-missing" : undefined;
};

/**
 * Wraps an evaluator so that a capture that lacks what it needs gives one `not-tested` result and never a clean one. An evaluator that needs
 * `bannerRead` is given the banner's buttons as its second argument; any other is given none.
 */
const guarded =
    (needs: Needs, run: (capture: ConsentCapture, buttons: CapturedButton[]) => RuleResult[]): ((capture: ConsentCapture) => RuleResult[]) =>
    (capture) => {
        const reason = unmet(capture, needs);

        return reason === undefined ? run(capture, needs.bannerRead === true ? (readBannerButtons(capture) ?? []) : []) : notTested(capture, reason);
    };

/** Third-party hosts of the requests that were made, once each. An aborted request is left out: it may never have reached the host. */
const thirdPartyHosts = (requests: ReadonlyArray<CapturedRequest>): string[] => [
    ...new Set(requests.filter((request) => request.party === "third" && !request.aborted).map((request) => request.host)),
];

/** The third-party hosts the start page called before any click, or undefined when that state was not captured. */
const startPageHosts = (capture: ConsentCapture): string[] | undefined =>
    capture.states.none.status === "captured" ? thirdPartyHosts(requestsOf(capture, "none", "first-load")) : undefined;

/**
 * The hosts of embedded frames the start page asked for before any click and the capture did not load (it loads no frame), or an
 * empty list when that state was not captured. Such a request is aborted, so `startPageHosts` leaves it out.
 */
const startPageFrameHosts = (capture: ConsentCapture): string[] =>
    capture.states.none.status === "captured"
        ? [
              ...new Set(
                  requestsOf(capture, "none", "first-load")
                      .filter((request) => request.isFrameRefused === true)
                      .map((request) => request.host),
              ),
          ]
        : [];

/** The hosts of one state and phase, or undefined when that phase was not captured; an empty list means it was captured with no third-party host. */
const hostsInPhase = (capture: ConsentCapture, state: ConsentState, phase: CapturePhase): string[] | undefined =>
    inPhase(capture, state, phase).length === 0 ? undefined : thirdPartyHosts(requestsOf(capture, state, phase));

/**
 * The third-party hosts before and after each captured consent choice, for the report's overview: the first load, and
 * the settled state after the reload (the click when no reload was captured). A state that was not captured is left out.
 */
const consentStateHosts = (capture: ConsentCapture): ConsentStateHosts[] =>
    CONSENT_STATES.filter((state) => capture.states[state].status === "captured").map((state) => {
        const before = hostsInPhase(capture, state, "first-load");
        const after =
            hostsInPhase(capture, state, "after-reload") ??
            (state === "accept" || state === "reject" ? hostsInPhase(capture, state, "after-click") : undefined);

        return { ...(after === undefined ? {} : { after }), ...(before === undefined ? {} : { before }), state };
    });

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const URL_SAFE = /^[\w%+./=~-]+$/;
const DIGIT = /\d/;
const LETTER = /[a-z]/i;

/** A value shaped like an identifier: a UUID, or sixteen or more URL-safe characters with a letter and a digit. A heuristic of ours, not a number from a source. */
const isIdShaped = (value: string): boolean => {
    const text = value.trim();

    return UUID.test(text) || (text.length >= 16 && URL_SAFE.test(text) && DIGIT.test(text) && LETTER.test(text));
};

/** The day a cookie expires as YYYY-MM-DD, or `session` for one that ends with the visit. */
const expiryOf = (cookie: CapturedCookie): string =>
    cookie.expires !== undefined && Number.isFinite(cookie.expires) && cookie.expires > 0
        ? new Date(cookie.expires * 1000).toISOString().slice(0, 10)
        : "session";

const originHostOf = (capture: ConsentCapture): string => (URL.canParse(capture.origin) ? new URL(capture.origin).host : "");

/** The text the start page shows before any click: its visible text, its links and its buttons. */
const startPageText = (capture: ConsentCapture): string =>
    inPhase(capture, "none", "first-load")
        .flatMap((snapshot) => [pageText(snapshot.html), ...snapshot.links.map((link) => link.text), ...snapshot.buttons.map((button) => button.text)])
        .join(" ");

const bannerButtons = (capture: ConsentCapture): CapturedButton[] => inPhase(capture, "none", "first-load").flatMap((snapshot) => snapshot.buttons);

/**
 * The buttons of the banner as the capture read it, or undefined when the banner was not read: it was recognised, but none of its buttons was found (a
 * button has a `layer` only when the capture found it inside a banner or a dialog) and it was not on screen when the page was read. A menu or a
 * search button elsewhere on the page says nothing about the banner. A banner that is on screen but whose container the capture could not name has
 * no button with a layer: its buttons are then among the page's.
 */
const readBannerButtons = (capture: ConsentCapture): CapturedButton[] | undefined => {
    const pageButtons = bannerButtons(capture);
    const ownButtons = pageButtons.filter((button) => button.layer !== undefined);

    if (ownButtons.length === 0 && !inPhase(capture, "none", "first-load").some((snapshot) => isBannerShown(snapshot))) {
        return undefined;
    }

    return ownButtons.length === 0 ? pageButtons : ownButtons;
};

/** A button that is not on the second layer: where the layer is unknown, it counts as shown. */
const isFirstLayer = (button: CapturedButton): boolean => button.layer !== "second";

export {
    bannerButtons,
    consentStateHosts,
    cookiesOf,
    dsgvo,
    dsk,
    dskTelemedien2021,
    expiryOf,
    guarded,
    inPhase,
    isFirstLayer,
    isIdShaped,
    notTested,
    originHostOf,
    planet49,
    readBannerButtons,
    requestsOf,
    snapshotsOf,
    startPageFrameHosts,
    startPageHosts,
    startPageText,
    STEP,
    storageOf,
    tdddg,
    thirdPartyHosts,
    uniqueBy,
};

export { READ_ON } from "@/lib/site-check/rules/consent/notice";
