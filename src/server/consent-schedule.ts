import { isNoBrowser } from "@/lib/site-check/capture/capture-consent";
import { STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import type { StateResult } from "@/lib/site-check/capture/state-result";
import type { ConsentState } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

/**
 * How the engine runs the four consent states. Each state has a browser and a context of its own and reads nothing another state produced, so they may
 * run side by side. What bounds how many is the memory of the browsers, how many sessions a hosted browser allows, and what the visited site makes of
 * several visits from one address at once.
 */

/** The most states run at once. The accessibility scan runs beside them in a browser of its own, so this is the number of browsers minus one. */
const CONSENT_PARALLEL_MAX = 2;

/** How many run at once with a browser launched on this machine, when `ENGINE_CONSENT_PARALLEL` is not set. */
const CONSENT_PARALLEL_LOCAL = 2;

/**
 * How many run at once with a hosted browser (`BROWSER_WS_ENDPOINT`), when `ENGINE_CONSENT_PARALLEL` is not set. A hosted browser is billed and limited by
 * its sessions: the free plan of the one this is built for allows 3 browsers at once and 1 new browser per 20 seconds, the paid plan 10 at once (overage is
 * charged per extra browser). Two states and the accessibility scan are 3 browsers for one check, and every check running at once adds its own.
 */
const CONSENT_PARALLEL_HOSTED = 1;

/** The least between the starts of two states, so the site does not see the visits arrive in one burst. */
const CONSENT_STAGGER_MS = 1000;

interface ConsentEnvironment {
    BROWSER_WS_ENDPOINT?: string | undefined;
    ENGINE_CONSENT_PARALLEL?: string | undefined;
}

/**
 * How many states run at once: `ENGINE_CONSENT_PARALLEL` when it is a whole number from 1 (one after another), at most `CONSENT_PARALLEL_MAX`; otherwise
 * by where the browser comes from, the same test as `createBrowserSource`: 1 with a hosted browser, 2 with a local one.
 */
const consentParallelOf = (env: ConsentEnvironment = process.env): number => {
    const parsed = Number(env.ENGINE_CONSENT_PARALLEL ?? Number.NaN);

    if (Number.isInteger(parsed) && parsed >= 1) {
        return Math.min(parsed, CONSENT_PARALLEL_MAX);
    }

    return (env.BROWSER_WS_ENDPOINT?.trim() ?? "") === "" ? CONSENT_PARALLEL_LOCAL : CONSENT_PARALLEL_HOSTED;
};

/**
 * The most time the four states can take from the first start: waves of `parallel` states that each use their whole budget, and the stagger of the first
 * wave. At the cap this is far below the window the states share, so none is shortened; at 1 it is the sum, which is more than the window.
 */
const consentWorstCaseMs = (parallel: number, staggerMs: number = CONSENT_STAGGER_MS): number =>
    Math.ceil(CONSENT_STATES.length / parallel) * STATE_BUDGET_MS + (parallel > 1 ? (parallel - 1) * staggerMs : 0);

interface ConsentSchedule {
    /** Waits `ms`; injected so a test runs without time. */
    pause?: ((ms: number) => Promise<void>) | undefined;
    parallel: number;
    /** Runs one state when its turn comes: what is left of the window is read then, not when the check started. */
    run: (state: ConsentState) => Promise<StateResult | undefined>;
    staggerMs?: number | undefined;
}

const sleep = async (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

/**
 * Runs the four states, at most `parallel` at once, and returns their results in the fixed order of `CONSENT_STATES`, whatever order they ended in.
 * Starts are at least `staggerMs` apart.
 *
 * A state that gives no result, or says there is no browser, ends the starting of the states that have not begun (the running ones go on): the others
 * would only wait for the same answer. A state that says so while another ran beside it may have met a limit on browser sessions, not the absence of
 * a browser: that is no end, and it is run once more when the rest are done, alone; the first that still has no browser ends the rest.
 */
const runConsentStates = async ({ parallel, pause = sleep, run, staggerMs = CONSENT_STAGGER_MS }: ConsentSchedule): Promise<Array<StateResult | undefined>> => {
    const results = new Map<ConsentState, StateResult | undefined>();
    const deferred: ConsentState[] = [];
    const queue = [...CONSENT_STATES];
    let isStopped = false;
    let running = 0;
    let lastStartAt = Number.NEGATIVE_INFINITY;

    const worker = async (): Promise<void> => {
        for (let state = queue.shift(); state !== undefined && !isStopped; state = queue.shift()) {
            // The start is claimed before the wait, so the next state is staggered from this one's start and not from its end.
            const startAt = parallel > 1 ? Math.max(Date.now(), lastStartAt + staggerMs) : Date.now();
            const wait = startAt - Date.now();

            lastStartAt = startAt;

            if (wait > 0) {
                // eslint-disable-next-line no-await-in-loop -- the stagger of this state's start
                await pause(wait);
            }

            if (isStopped) {
                return;
            }

            const hasCompany = running > 0;

            running += 1;

            // eslint-disable-next-line no-await-in-loop -- this worker's next state starts when this one ends
            const result = await run(state);

            running -= 1;
            results.set(state, result);

            if (result !== undefined && isNoBrowser(result) && hasCompany) {
                deferred.push(state);
            } else if (result === undefined || isNoBrowser(result)) {
                isStopped = true;
            }
        }
    };

    await Promise.all(Array.from({ length: Math.min(parallel, CONSENT_STATES.length) }, async () => worker()));

    for (const state of CONSENT_STATES.filter((entry) => deferred.includes(entry))) {
        // eslint-disable-next-line no-await-in-loop -- one state after the other, alone
        const again = await run(state);

        results.set(state, again);

        if (again === undefined || isNoBrowser(again)) {
            break;
        }
    }

    return CONSENT_STATES.map((state) => results.get(state));
};

export type { ConsentSchedule };
export { CONSENT_PARALLEL_HOSTED, CONSENT_PARALLEL_LOCAL, CONSENT_PARALLEL_MAX, CONSENT_STAGGER_MS, consentParallelOf, consentWorstCaseMs, runConsentStates };
