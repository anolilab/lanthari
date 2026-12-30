import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import type { StateResult } from "@/lib/site-check/capture/state-result";
import { notTested } from "@/lib/site-check/capture/state-result";
import type { ConsentState } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import {
    CONSENT_PARALLEL_HOSTED,
    CONSENT_PARALLEL_LOCAL,
    CONSENT_PARALLEL_MAX,
    CONSENT_STAGGER_MS,
    consentParallelOf,
    consentWorstCaseMs,
    runConsentStates,
} from "@/server/consent-schedule";

const captured = (state: ConsentState): StateResult => ({ banner: { isRecognised: false }, capture: { snapshots: [], state, status: "captured" } });

/** A state that ends when the test says so. */
const gate = () => {
    let release: (result: StateResult | undefined) => void = () => undefined;
    const done = new Promise<StateResult | undefined>((resolve) => {
        release = resolve;
    });

    return { done, release };
};

const flush = async (): Promise<void> => {
    for (let turn = 0; turn < 10; turn += 1) {
        // eslint-disable-next-line no-await-in-loop -- lets every pending promise step
        await Promise.resolve();
    }
};

describe("how many consent states run at once", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    const HOSTED = "wss://browser.example.test/session";

    it.each([
        ["a local browser, nothing set", {}, CONSENT_PARALLEL_LOCAL],
        ["a hosted browser, nothing set", { BROWSER_WS_ENDPOINT: HOSTED }, CONSENT_PARALLEL_HOSTED],
        ["a local browser, 1 set", { ENGINE_CONSENT_PARALLEL: "1" }, 1],
        ["a local browser, 2 set", { ENGINE_CONSENT_PARALLEL: "2" }, 2],
        ["a hosted browser, 1 set", { BROWSER_WS_ENDPOINT: HOSTED, ENGINE_CONSENT_PARALLEL: "1" }, 1],
        ["a hosted browser, 2 set: the value wins", { BROWSER_WS_ENDPOINT: HOSTED, ENGINE_CONSENT_PARALLEL: "2" }, 2],
        ["a hosted browser, more than the cap set", { BROWSER_WS_ENDPOINT: HOSTED, ENGINE_CONSENT_PARALLEL: "4" }, CONSENT_PARALLEL_MAX],
        ["an endpoint of blanks is no hosted browser", { BROWSER_WS_ENDPOINT: "  " }, CONSENT_PARALLEL_LOCAL],
    ])("is decided by where the browser comes from and by the value set: %s", (_name, env, expected) => {
        expect(consentParallelOf(env)).toBe(expected);
    });

    it.each(["", "0", "-1", "x", "1.5"])("takes %j for a value not set, so the browser decides", (value) => {
        expect(consentParallelOf({ ENGINE_CONSENT_PARALLEL: value })).toBe(CONSENT_PARALLEL_LOCAL);
        expect(consentParallelOf({ BROWSER_WS_ENDPOINT: HOSTED, ENGINE_CONSENT_PARALLEL: value })).toBe(CONSENT_PARALLEL_HOSTED);
    });

    it("reads the process environment when none is given", () => {
        vi.stubEnv("BROWSER_WS_ENDPOINT", HOSTED);
        vi.stubEnv("ENGINE_CONSENT_PARALLEL", "");

        expect(consentParallelOf()).toBe(CONSENT_PARALLEL_HOSTED);

        vi.stubEnv("ENGINE_CONSENT_PARALLEL", "2");

        expect(consentParallelOf()).toBe(2);
    });
});

describe("the most time the four states can take", () => {
    it("is waves of states that each use their whole budget, plus the stagger of the first wave", () => {
        expect(consentWorstCaseMs(1)).toBe(4 * STATE_BUDGET_MS);
        expect(consentWorstCaseMs(2)).toBe(2 * STATE_BUDGET_MS + CONSENT_STAGGER_MS);
        expect(consentWorstCaseMs(4, 500)).toBe(STATE_BUDGET_MS + 1500);
    });
});

describe("running the consent states", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("runs at most `parallel` states at once and starts the next when one ends", async () => {
        const gates = new Map(CONSENT_STATES.map((state) => [state, gate()]));
        const started: ConsentState[] = [];
        let inFlight = 0;
        let peak = 0;
        const all = runConsentStates({
            parallel: 2,
            run: async (state) => {
                started.push(state);
                inFlight += 1;
                peak = Math.max(peak, inFlight);

                const result = await gates.get(state)?.done;

                inFlight -= 1;

                return result;
            },
        });

        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS);

        expect(started).toStrictEqual(["none", "reject"]);

        gates.get("reject")?.release(captured("reject"));
        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS);

        expect(started).toStrictEqual(["none", "reject", "accept"]);

        gates.get("none")?.release(captured("none"));
        gates.get("accept")?.release(captured("accept"));
        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS);
        gates.get("gpc")?.release(captured("gpc"));
        await all;

        expect(started).toStrictEqual(["none", "reject", "accept", "gpc"]);
        expect(peak).toBe(2);
    });

    it("gives the results in the fixed order of the states, whatever order they ended in", async () => {
        const gates = new Map(CONSENT_STATES.map((state) => [state, gate()]));
        const all = runConsentStates({ parallel: 2, run: async (state) => gates.get(state)?.done });

        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS);
        gates.get("reject")?.release(captured("reject"));
        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS);
        gates.get("accept")?.release(captured("accept"));
        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS);
        gates.get("gpc")?.release(captured("gpc"));
        gates.get("none")?.release(captured("none"));

        const results = await all;

        expect(results.map((result) => result?.capture.state)).toStrictEqual(["none", "reject", "accept", "gpc"]);
    });

    it("starts two states at least the stagger apart, and the later ones when a place is free", async () => {
        const startedAt: Record<string, number> = {};
        const begin = Date.now();
        const all = runConsentStates({
            parallel: 2,
            run: async (state) => {
                startedAt[state] = Date.now() - begin;
                await new Promise((resolve) => {
                    setTimeout(resolve, 10_000);
                });

                return captured(state);
            },
        });

        await vi.advanceTimersByTimeAsync(60_000);
        await all;

        expect(startedAt["none"]).toBe(0);
        expect(startedAt["reject"]).toBe(CONSENT_STAGGER_MS);
        // The next states start when a place is free: the first ends at 10 s, the second at 11 s.
        expect(startedAt["accept"]).toBe(10_000);
        expect(startedAt["gpc"]).toBe(11_000);
    });

    it("does not stagger and does not overlap states when only one runs at a time", async () => {
        const pause = vi.fn(async () => undefined);
        let inFlight = 0;
        let peak = 0;

        await runConsentStates({
            parallel: 1,
            pause,
            run: async (state) => {
                inFlight += 1;
                peak = Math.max(peak, inFlight);
                await flush();
                inFlight -= 1;

                return captured(state);
            },
        });

        expect(peak).toBe(1);
        expect(pause).not.toHaveBeenCalled();
    });

    it("lets the other states run to their end when one is not tested, whatever its reason", async () => {
        const results = await runConsentStates({
            parallel: 2,
            pause: async () => undefined,
            run: async (state) => (state === "reject" ? notTested(state, "challenge-page") : captured(state)),
        });

        expect(results.map((result) => result?.capture.status)).toStrictEqual(["captured", "not-tested", "captured", "captured"]);
        expect(results[1]?.capture).toMatchObject({ reason: "challenge-page" });
    });

    it("stops starting states after one that gave no result, and the running ones still end", async () => {
        const started: ConsentState[] = [];
        const results = await runConsentStates({
            parallel: 2,
            pause: async () => undefined,
            run: async (state) => {
                started.push(state);

                return state === "none" ? undefined : captured(state);
            },
        });

        // `reject` was already running beside `none`; nothing starts after the stop.
        expect(started).not.toContain("accept");
        expect(started).not.toContain("gpc");
        expect(results[0]).toBeUndefined();
        expect(results[2]).toBeUndefined();
    });

    it("stops after the first state when there is no browser, as one after another does", async () => {
        const started: ConsentState[] = [];
        const results = await runConsentStates({
            parallel: 1,
            run: async (state) => {
                started.push(state);

                return notTested(state, "browser-unavailable");
            },
        });

        expect(started).toStrictEqual(["none"]);
        expect(results.map((result) => result?.capture.status)).toStrictEqual(["not-tested", undefined, undefined, undefined]);
    });

    it("runs a state once more alone when it found no browser while another ran beside it, and the others are not stopped by it", async () => {
        const calls: ConsentState[] = [];
        let rejectCalls = 0;
        const results = await runConsentStates({
            parallel: 2,
            pause: async () => undefined,
            run: async (state) => {
                calls.push(state);

                if (state === "reject") {
                    rejectCalls += 1;

                    // A limit on browser sessions: the first try beside another state finds none, the second, alone, does.
                    return rejectCalls === 1 ? notTested(state, "browser-unavailable") : captured(state);
                }

                await flush();

                return captured(state);
            },
        });

        expect(calls.filter((state) => state === "reject")).toHaveLength(2);
        expect(calls).toContain("accept");
        expect(calls).toContain("gpc");
        expect(results.map((result) => result?.capture.status)).toStrictEqual(["captured", "captured", "captured", "captured"]);
    });

    it("does not begin the state that waits for its stagger when the first found no browser", async () => {
        const calls: ConsentState[] = [];
        const all = runConsentStates({
            parallel: 2,
            run: async (state) => {
                calls.push(state);

                return notTested(state, "browser-unavailable");
            },
        });

        await vi.advanceTimersByTimeAsync(CONSENT_STAGGER_MS * 2);

        const results = await all;

        // `none` started alone and found none: that ends it, before `reject` is begun.
        expect(calls).toStrictEqual(["none"]);
        expect(results.map((result) => result?.capture.status)).toStrictEqual(["not-tested", undefined, undefined, undefined]);
    });
});
