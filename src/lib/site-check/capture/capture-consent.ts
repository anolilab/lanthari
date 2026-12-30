import type { CaptureDeps } from "@/lib/site-check/capture/capture-state";
import { captureState } from "@/lib/site-check/capture/capture-state";
import type { StateResult } from "@/lib/site-check/capture/state-result";
import { consentCaptureOf, notTested } from "@/lib/site-check/capture/state-result";
import { shouldStopAfter } from "@/lib/site-check/skipped";
import type { ConsentCapture, ConsentState, StateFailure } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

/**
 * The four consent states of one site, one after the other: each state is a fresh browser session, so no state sees what
 * another one stored. Four sessions per run; see the README for what a caller counts against a visitor's allowance.
 */

const isNoBrowser = (result: StateResult): boolean => result.capture.status === "not-tested" && result.capture.reason === "browser-unavailable";

/** The reason that ends the run, when this state's result says the next ones would only wait for the same answer. */
const stoppingReason = (result: StateResult): StateFailure | undefined =>
    result.capture.status === "not-tested" && shouldStopAfter(result.capture.reason) ? result.capture.reason : undefined;

/**
 * Captures all four states and returns what the consent rules read. Never throws. When a state ends the run (`shouldStopAfter`,
 * the rule the page uses too), the states after it are not tried and carry the same reason: each would only wait for the same answer.
 */
const captureConsent = async (origin: string, dependencies: CaptureDeps = {}): Promise<ConsentCapture> => {
    const results: Partial<Record<ConsentState, StateResult>> = {};
    let stopped: StateFailure | undefined;

    for (const state of CONSENT_STATES) {
        // eslint-disable-next-line no-await-in-loop -- one session after the other, on purpose
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one session after the other, and a state that ends the run decides whether the next is tried
        const result: StateResult = stopped === undefined ? await captureState(origin, state, dependencies) : notTested(state, stopped);

        stopped ??= stoppingReason(result);
        results[state] = result;
    }

    return consentCaptureOf(origin, results);
};

export { captureConsent, isNoBrowser };
