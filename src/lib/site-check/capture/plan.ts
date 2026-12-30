import type { BannerActionFailure } from "@/lib/site-check/consent/driver";
import type { CapturePhase, ConsentState, PageSnapshot, StateFailure } from "@/lib/site-check/snapshot";

/**
 * What a consent state does, apart from the browser. A visitor's choice is a click (`reject`, `accept`), nothing (`none`)
 * or a signal (`gpc`). Every state loads the page, and every state reloads it to see what the site does with the choice.
 */

/** The phases of a state, in the order they are captured. */
const phasesOf = (state: ConsentState): ReadonlyArray<CapturePhase> =>
    state === "reject" || state === "accept" ? ["first-load", "after-click", "after-reload"] : ["first-load", "after-reload"];

/** Only a click needs a banner the rule library recognises; `none` and `gpc` are captured with or without one. */
const isBannerRequired = (state: ConsentState): boolean => state === "reject" || state === "accept";

/** True when the snapshots hold every phase of the state, in order. A state with a missing phase is not captured. */
const isComplete = (state: ConsentState, snapshots: ReadonlyArray<PageSnapshot>): boolean => {
    const phases = phasesOf(state);

    return snapshots.length === phases.length && snapshots.every((snapshot, index) => snapshot.phase === phases[index] && snapshot.state === state);
};

/**
 * Why a banner could not be answered, in the codes the report has a text for. A rule that matched a banner which is not on
 * the page counts as a banner that was not recognised there. A rule that failed halfway found the banner and lacked a
 * button it could press.
 */
const failureOfAction = (reason: BannerActionFailure | undefined): StateFailure => {
    switch (reason) {
        case "not-recognised":
        case "not-visible": {
            return "banner-not-recognised";
        }
        case "rule-failed": {
            return "button-missing";
        }
        case "timeout": {
            return "timeout";
        }
        default: {
            return "error";
        }
    }
};

/** True when the rule library matched a banner, whether or not the click then worked. */
const isBannerMatched = (reason: BannerActionFailure | undefined): boolean =>
    reason !== "not-recognised" && reason !== "script-blocked" && reason !== "unavailable";

export { failureOfAction, isBannerMatched, isBannerRequired, isComplete, phasesOf };
