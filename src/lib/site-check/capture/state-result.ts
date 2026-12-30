import type { BannerFacts, ConsentCapture, ConsentState, StateCapture, StateFailure } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

/**
 * What one captured consent state is, and the state that was not tested. This module imports nothing from the browser
 * layer, so the code that judges tickets can use it without loading a browser.
 */

/** What the capture found out about the banner in this state. */
interface BannerObservation {
    /** The click steps the rule library counted, when it did and the state clicked. */
    clicks?: number | undefined;
    /** True when the rule library matched a banner. */
    isRecognised: boolean;
    tool?: string | undefined;
}

interface StateResult {
    banner: BannerObservation;
    capture: StateCapture;
    /** A JPEG screenshot of the settled state as base64 when the check asked for screenshots. Never part of a ticket. */
    screenshot?: string | undefined;
}

const NO_BANNER: BannerObservation = { isRecognised: false };

const notTested = (state: ConsentState, reason: StateFailure, banner: BannerObservation = NO_BANNER): StateResult => {
    return { banner, capture: { reason, state, status: "not-tested" } };
};

/**
 * The banner facts of a whole run from the states that were captured so far. The tool and whether a banner was recognised
 * come from any state that saw one; the click counts come from the states that clicked.
 */
const mergeBannerFacts = (results: Partial<Record<ConsentState, BannerObservation | undefined>>): BannerFacts => {
    const seen = CONSENT_STATES.map((state) => results[state]).filter((observation): observation is BannerObservation => observation !== undefined);

    return {
        acceptClicks: results.accept?.clicks,
        isRecognised: seen.some((observation) => observation.isRecognised),
        rejectClicks: results.reject?.clicks,
        tool: seen.find((observation) => observation.tool !== undefined)?.tool,
    };
};

/**
 * What the consent rules read, from the states that were captured. A state that is missing counts as not tested because
 * there was no browser for it.
 */
const consentCaptureOf = (origin: string, results: Partial<Record<ConsentState, StateResult | undefined>>): ConsentCapture => {
    const stateOf = (state: ConsentState): StateCapture => (results[state] ?? notTested(state, "browser-unavailable")).capture;

    return {
        banner: mergeBannerFacts(Object.fromEntries(CONSENT_STATES.map((state) => [state, results[state]?.banner]))),
        origin,
        states: { accept: stateOf("accept"), gpc: stateOf("gpc"), none: stateOf("none"), reject: stateOf("reject") },
    };
};

export type { BannerObservation, StateResult };
export { consentCaptureOf, mergeBannerFacts, NO_BANNER, notTested };
