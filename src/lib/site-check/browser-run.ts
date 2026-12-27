import type { BrowserStep, Skipped } from "@/lib/site-check/skipped";
import { isSkippedReason, reasonOfError, shouldStopAfter } from "@/lib/site-check/skipped";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

/**
 * The browser steps of a check as the visitor's page runs them: the four consent states one after the other, then the
 * accessibility scan, then the page speed measurement of the start page. The measurement comes last and alone, since it
 * would show longer blocking times next to another step. Each step is a call of its own, since a function may run for 60
 * seconds. The page hands this the call and gets back the tickets and, for each step that gave none, why (`Skipped`).
 * This module imports no server code, so the page can use it and a test can run it without a browser.
 */

const isConsentStep = (step: BrowserStep): boolean => (CONSENT_STATES as ReadonlyArray<string>).includes(step);

/** What a step's server function answers: a ticket, or a fixed error code. Nothing when the call itself failed. */
type StepAnswer = { error: string; ok: false } | { ok: true; ticket: string } | undefined;

interface BrowserRun {
    skipped: Skipped;
    tickets: Partial<Record<BrowserStep, string>>;
}

/**
 * Runs the steps. A consent state that ends the run (`shouldStopAfter`: no browser, busy, over the limit) is not
 * followed by the other states: each would only wait for the same answer, and each carries the same reason. The
 * accessibility scan and the page speed measurement are tried either way, and an answer that is no ticket only leaves its
 * checks as not tested.
 * `onStep` is told which step starts (the index in the order above), and the number of the steps when all are done.
 */
const runBrowserSteps = async (call: (step: BrowserStep) => Promise<StepAnswer>, onStep: (index: number) => void): Promise<BrowserRun> => {
    const run: BrowserRun = { skipped: {}, tickets: {} };
    let stopped: ReturnType<typeof reasonOfError> | undefined;

    const attempt = async (step: BrowserStep, index: number): Promise<void> => {
        onStep(index);

        const answer = await call(step);

        if (answer?.ok === true) {
            run.tickets[step] = answer.ticket;

            return;
        }

        const reason = reasonOfError(answer?.error);

        if (isSkippedReason(reason)) {
            run.skipped[step] = reason;
        }

        if (isConsentStep(step) && shouldStopAfter(reason)) {
            stopped = reason;
        }
    };

    for (const [index, state] of CONSENT_STATES.entries()) {
        if (stopped === undefined) {
            // eslint-disable-next-line no-await-in-loop -- one browser session after the other, on purpose
            await attempt(state, index);
        } else if (isSkippedReason(stopped)) {
            run.skipped[state] = stopped;
        }
    }

    onStep(CONSENT_STATES.length);
    await attempt("accessibility", CONSENT_STATES.length);
    await attempt("performance", CONSENT_STATES.length + 1);
    onStep(CONSENT_STATES.length + 2);

    return run;
};

export type { BrowserRun, StepAnswer };
export { runBrowserSteps };
