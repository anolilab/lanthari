import type { AddressPolicy } from "@/lib/public-url/url";
import type { A11yShotRef } from "@/lib/site-check/a11y/collect-shots";
import { collectShots } from "@/lib/site-check/a11y/collect-shots";
import { scanSample } from "@/lib/site-check/a11y/scan-site.server";
import { sealAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import { isNoBrowser } from "@/lib/site-check/capture/capture-consent";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { MIN_STATE_MS, STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import type { StateResult } from "@/lib/site-check/capture/state-result";
import { notTested } from "@/lib/site-check/capture/state-result";
import { sealTicket } from "@/lib/site-check/capture/ticket";
import type { LoginStepInput } from "@/lib/site-check/login/from-ticket";
import { scanLoggedIn } from "@/lib/site-check/login/logged-in.server";
import { sealLoggedInTicket } from "@/lib/site-check/login/ticket";
import type { LoginOutcome, LoginRequest, LoginSkip } from "@/lib/site-check/login/types";
import { measurePerformance, TOTAL_BUDGET_MS } from "@/lib/site-check/performance/measure-site.server";
import { sealPerformanceTicket } from "@/lib/site-check/performance/ticket";
import { openDocumentBook } from "@/lib/site-check/discover/robots-gate.server";
import { hostLedger } from "@/lib/site-check/host-ledger";
import { askStartPage } from "@/lib/site-check/start-answer.server";
import type { BrowserTickets, Skipped } from "@/lib/site-check/skipped";
import { BROWSER_STEPS } from "@/lib/site-check/skipped";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import type { ConsentState } from "@/lib/site-check/snapshot";
import { measured, noted } from "@/lib/site-check/timeline";
import { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS } from "@/server/check-limits";
import { consentParallelOf, runConsentStates } from "@/server/consent-schedule";

/**
 * The browser steps of a check, apart from the engine's HTTP server so that another entry (one that runs on a developer's own machine) can
 * compose them: the four consent states, the accessibility scan, the stored login and the page speed measurement, each sealed in a ticket.
 */

/** What the service says about the site's stored login: the details and the pages to read, or only that it did not ask this time. */
type LoginInput = LoginRequest | { skipped: LoginSkip };

/** A browser step that throws gave no result: the checks report it as "no browser was available". */
const settle = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
        return await work();
    } catch {
        return undefined;
    }
};

/** What the browser steps of one check take from its request: the pinned pages for the page speed measurement, the stored login, and what the accessibility scan is asked for. */
interface BrowserStepsRequest {
    /**
     * The test of the robots.txt of the host the start page landed on, for a check that follows it (`robotsGate`): the pages the accessibility scan picks and the pinned
     * pages the page speed measurement reads are asked for only when it allows them. Without it they are read whatever the file says.
     */
    isPathAllowed?: ((pathWithQuery: string) => boolean) | undefined;
    login?: LoginInput | undefined;
    pinned: ReadonlyArray<string>;
    screenshots?: true | undefined;
    evidence?: true | undefined;
    tabs?: number | undefined;
}

/**
 * One consent state with what is left of the window (`left`, read when the state starts): given the whole of its budget, or shortened to `left` when the window has less, or not
 * started when it has under `MIN_STATE_MS` (reported as not tested for the time). The budget it started with is noted either way, so a shortened or skipped
 * state shows in the answer's diagnostics. Without a result (the step threw) the state ended in `no-result`.
 */
const runConsentState = async (
    origin: string,
    state: ConsentState,
    left: number,
    policy: AddressPolicy | undefined,
    isDocumentAllowed?: (url: string) => Promise<boolean>,
    stateScreenshots?: true,
): Promise<StateResult | undefined> => {
    const isSkipped = left < MIN_STATE_MS;
    const budgetMs = isSkipped ? 0 : Math.min(STATE_BUDGET_MS, left);

    noted(`consent:${state}`, {
        budgetMs,
        isShortened: !isSkipped && left < STATE_BUDGET_MS,
        offsetMs: CONSENT_WINDOW_MS - left,
        ...(isSkipped && { skipped: "deadline" }),
    });

    if (isSkipped) {
        return notTested(state, "deadline");
    }

    // The site asked to be left alone while an earlier state was running: no browser is opened for it.
    const stopped = hostLedger()?.browserStopped(origin);

    if (stopped !== undefined) {
        return notTested(state, stopped);
    }

    const result = await measured(`consent:${state}`, async () =>
        settle(async () =>
            captureState(origin, state, {
                budgetMs,
                refuseFrames: true,
                ...(isDocumentAllowed !== undefined && { isDocumentAllowed }),
                ...(policy !== undefined && { policy }),
                ...(stateScreenshots === true && { stateScreenshots: true }),
            }),
        ),
    );

    noted(`consent:${state}`, { outcome: result === undefined ? "no-result" : result.capture.status === "captured" ? "captured" : result.capture.reason });

    return result;
};

/** What the steps need besides the request: the secret that seals their results, and the addresses to reach although they are not public (none, for the engine's server). */
interface BrowserStepsOptions {
    policy?: AddressPolicy | undefined;
    secret: string;
}

/**
 * The browser steps of one check: the four consent states, a few at a time, and the accessibility scan at once, and the page
 * speed measurement (the start page and up to four pinned pages) once both are done. A step without a browser gives no ticket, which the checks report as
 * "no browser was available"; a result too large for a ticket is reported so.
 */
type BrowserStepsResult = {
    login: LoginStepInput | undefined;
    loginOutcome: LoginOutcome | undefined;
    loginTimedOut?: true;
    shots: A11yShotRef[];
    skipped: Skipped;
    stateShots?: { base64: string; state: ConsentState }[];
    tickets: BrowserTickets;
};

const runBrowserSteps = async (
    origin: string,
    { evidence, isPathAllowed, login, pinned, screenshots, tabs }: BrowserStepsRequest,
    { policy, secret }: BrowserStepsOptions,
    isDocumentAllowed?: (url: string) => Promise<boolean>,
): Promise<BrowserStepsResult> => {
    const startedAt = Date.now();
    // Passed on to a step only when there is one, so a check without a policy calls every step exactly as it always did.
    const guarded = policy === undefined ? [] : ([{ policy }] as const);
    // A check that follows robots.txt lets the scan of the sample leave out the pages the file closes.
    // The test of the file's documents exists whenever the check follows the file (`browserSteps` opens it then); were it missing, the sample would be closed to every document, never open to all.
    const sampleGuard =
        isPathAllowed === undefined
            ? guarded
            : ([{ ...(policy !== undefined && { policy }), respectRobots: { isDocumentAllowed: isDocumentAllowed ?? (async () => false) } }] as const);
    const tickets: BrowserTickets = {};
    const skipped: Skipped = {};
    let shots: A11yShotRef[] = [];
    const stateShots: { base64: string; state: ConsentState }[] = [];
    // A site with a login stored always has this: a ticket, or the reason there is none. A site without one has none.
    let loginStep: LoginStepInput | undefined = login === undefined ? undefined : "skipped" in login ? { skipped: login.skipped } : {};
    let loginOutcome: LoginOutcome | undefined;
    // The step ran and gave no outcome (it threw or ran out of time): the login was reached, unlike a check without a browser, where it never started.
    let loginTimedOut: true | undefined;

    if (process.env.ENGINE_BROWSER === "0") {
        return { login: loginStep, loginOutcome, shots, skipped, stateShots, tickets };
    }

    // The start page is asked for once, alone, before any browser opens: a site that asks to be left alone (429, or 503 with Retry-After), or whose start page
    // redirects in a circle, is not visited by a browser step, and every step says why. The login is left out the same way as without a browser.
    const refusal = await measured("start-answer", async () => askStartPage(origin, { policy }));

    if (refusal !== undefined) {
        for (const step of BROWSER_STEPS) {
            skipped[step] = refusal;
        }

        return { login: loginStep, loginOutcome, shots, skipped, stateShots, tickets };
    }

    // At most `consentParallelOf()` states at once, each in a browser of its own (`consent-schedule.ts`): five browsers starting at once on one machine ran out of each state's time budget.
    const consent = measured("consent", async () => {
        const results = await runConsentStates({
            parallel: consentParallelOf(),
            run: async (state) =>
                runConsentState(origin, state, startedAt + CONSENT_WINDOW_MS - Date.now(), policy, isDocumentAllowed, evidence === true ? true : undefined),
        });

        // Sealed in the fixed order of the states, whatever order they ended in. A state without a result, or without a browser, gives no ticket.
        for (const [index, state] of CONSENT_STATES.entries()) {
            const result = results[index];

            if (result === undefined || isNoBrowser(result)) {
                continue;
            }

            if (result.screenshot !== undefined) {
                stateShots.push({ base64: result.screenshot, state });
            }

            const ticket = sealTicket(secret, origin, result);

            if (ticket === undefined) {
                skipped[state] = "too-large";
            } else {
                tickets[state] = ticket;
            }
        }
    });
    const accessibility = (async () => {
        const stopped = hostLedger()?.browserStopped(origin);

        if (stopped !== undefined) {
            skipped.accessibility = stopped;

            return;
        }

        const outcome = await measured("accessibility", async () => settle(async () => scanSample(origin, { screenshots, tabs }, ...sampleGuard)));

        if (outcome?.ok !== true) {
            if (outcome?.error === "load_failed") {
                skipped.accessibility = outcome.reason ?? "start-page";
            }

            return;
        }

        // Taken out before the seal: a ticket never carries a picture.
        shots = screenshots === true ? collectShots(outcome.scan) : [];

        const ticket = sealAccessibilityTicket(secret, origin, outcome.scan);

        if (ticket === undefined) {
            skipped.accessibility = "too-large";
        } else {
            tickets.accessibility = ticket;
        }
    })().then(async () => {
        // After the accessibility scan, in the same branch: one browser at a time on the site, and inside the time the consent states take.
        if (login === undefined || "skipped" in login) {
            return;
        }

        const scan = await measured("login", async () => settle(async () => scanLoggedIn(origin, login, ...guarded)));

        if (scan === undefined) {
            loginOutcome = "unavailable";
            loginTimedOut = true;

            return;
        }

        loginOutcome = scan.outcome;
        loginStep = { ticket: sealLoggedInTicket(secret, origin, scan) };
    });

    await Promise.all([consent, accessibility]);

    // Alone in the browser: next to the accessibility scan the same page showed a longer total blocking time and a later largest paint.
    const budgetMs = Math.min(TOTAL_BUDGET_MS, CHECK_LIMIT_MS - AFTER_BROWSER_RESERVE_MS - (Date.now() - startedAt));

    noted("page-speed", { budgetMs });

    const stoppedBeforeSpeed = hostLedger()?.browserStopped(origin);

    if (stoppedBeforeSpeed !== undefined) {
        skipped.performance = stoppedBeforeSpeed;

        return { login: loginStep, loginOutcome, ...(loginTimedOut !== undefined && { loginTimedOut }), shots, skipped, stateShots, tickets };
    }

    const outcome = await measured("page-speed", async () =>
        settle(async () =>
            measurePerformance(origin, isPathAllowed === undefined ? pinned : pinned.filter((path) => isPathAllowed(path)), {
                budgetMs,
                ...(isDocumentAllowed !== undefined && { isDocumentAllowed }),
                ...(policy !== undefined && { policy }),
            }),
        ),
    );

    if (outcome?.ok === true) {
        const ticket = sealPerformanceTicket(secret, origin, outcome.scan);

        if (ticket === undefined) {
            skipped.performance = "too-large";
        } else {
            tickets.performance = ticket;
        }
    }

    return { login: loginStep, loginOutcome, ...(loginTimedOut !== undefined && { loginTimedOut }), shots, skipped, stateShots, tickets };
};

/**
 * The browser steps of one check. A check that follows robots.txt (its request carries the test of the file, `isPathAllowed`) has each step hold every document the browser
 * requests to the robots.txt of the document's own host before it is requested: the start page, each hop of a redirect, and a page the site's script moves to. The file of each host
 * is read once for the check. Without it the steps run as they always did.
 */
const browserSteps = async (origin: string, request: BrowserStepsRequest, options: BrowserStepsOptions): Promise<BrowserStepsResult> => {
    const book = request.isPathAllowed === undefined ? undefined : openDocumentBook({ deadlineMs: CHECK_LIMIT_MS, policy: options.policy });

    try {
        return await runBrowserSteps(origin, request, options, book?.allows);
    } finally {
        book?.dispose();
    }
};

export type { BrowserStepsOptions, BrowserStepsRequest, LoginInput };
export { browserSteps, settle };
