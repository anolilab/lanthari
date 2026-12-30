import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MIN_STATE_MS, STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import { notTested } from "@/lib/site-check/capture/state-result";
import { FETCH_LIMITS } from "@/lib/site-check/fetch.server";
import { areaContext } from "@/lib/site-check/legal-area";
import { CONSENT_PARALLEL_MAX, CONSENT_STAGGER_MS, consentWorstCaseMs } from "@/server/consent-schedule";
import type { CheckInput } from "@/server/engine-server";
import { budgetsAfterBrowser, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, defaultCheck, MIN_SCAN_MS, REPORT_RESERVE_MS } from "@/server/engine-server";

/**
 * The four consent states take up to `STATE_BUDGET_MS` each, one after the other, and a slow site uses all of it: 108 seconds. The check has 120 in all,
 * and the pages are loaded, the links and the shop pages checked and the report made after the browser steps. The consent states therefore share a window
 * (`CONSENT_WINDOW_MS`) that leaves the HTTP scan its minimum, and the page speed step takes what is left.
 */

const { captureState, scanSample } = vi.hoisted(() => ({ captureState: vi.fn(), scanSample: vi.fn() }));

vi.mock(import("@/lib/site-check/a11y/scan-site.server"), () => ({ scanSample }) as never);
vi.mock(import("@/lib/site-check/capture/capture-state"), () => ({ captureState }) as never);
vi.mock(import("@/lib/site-check/start-answer.server"), () => ({ askStartPage: async () => undefined }) as never);
vi.mock(
    import("@/lib/site-check/performance/measure-site.server"),
    async (importOriginal) =>
        ({
            ...(await importOriginal<typeof import("@/lib/site-check/performance/measure-site.server")>()),
            measurePerformance: vi.fn(async () => ({ ok: false })),
        }) as never,
);

const ORIGIN = "https://consent-window.example.test";
const input = { budget: undefined, context: areaContext(), links: undefined, locale: "de", pinned: [], rotation: [], url: ORIGIN } as CheckInput;

describe("the time the consent states share", () => {
    it("is what leaves the HTTP scan its minimum: the states, the scan's least, the link check's and the shop's least, and the report fit into the check's time", () => {
        expect(budgetsAfterBrowser(0, CONSENT_WINDOW_MS).scanMs).toBeGreaterThanOrEqual(MIN_SCAN_MS);
        expect(CONSENT_WINDOW_MS + REPORT_RESERVE_MS).toBeLessThan(CHECK_LIMIT_MS);
        // One millisecond more of the browser steps and the scan would have less than its minimum.
        expect(budgetsAfterBrowser(0, CONSENT_WINDOW_MS + 100).scanMs).toBeLessThan(MIN_SCAN_MS);
    });

    it("is shorter than four states that each use their whole budget: without it, a slow site left the scan 1.8 seconds, and the page speed none", () => {
        const worst = 4 * STATE_BUDGET_MS;

        expect(worst).toBe(108_000);
        expect(budgetsAfterBrowser(0, worst).scanMs).toBeLessThan(MIN_SCAN_MS);
        expect(budgetsAfterBrowser(0, worst).scanMs).toBeLessThan(FETCH_LIMITS.deadlineMs / 10);
        expect(CONSENT_WINDOW_MS).toBeLessThan(worst);
    });
});

describe("the time the consent states need when some run at once", () => {
    it("is below the window at the cap, so no state is shortened or skipped there, and above it when they run one after another", () => {
        expect(consentWorstCaseMs(CONSENT_PARALLEL_MAX)).toBeLessThan(CONSENT_WINDOW_MS);
        expect(consentWorstCaseMs(1)).toBeGreaterThan(CONSENT_WINDOW_MS);
        // At the cap the pages after the browser steps keep their minimum even when every state uses its whole budget.
        expect(budgetsAfterBrowser(0, consentWorstCaseMs(CONSENT_PARALLEL_MAX)).scanMs).toBeGreaterThanOrEqual(MIN_SCAN_MS);
    });
});

describe("the consent states of a check that run side by side", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubEnv("ENGINE_CONSENT_PARALLEL", "2");
        scanSample.mockResolvedValue({ error: "load_failed", ok: false });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        captureState.mockReset();
        scanSample.mockReset();
    });

    it("runs two at once, each with its whole budget, staggered, and shortens or skips none when every state uses its whole budget", async () => {
        const starts: Array<[string, number, number | undefined]> = [];
        let inFlight = 0;
        let peak = 0;
        const begin = Date.now();

        captureState.mockImplementation(async (_origin: string, state: Parameters<typeof notTested>[0], options: { budgetMs?: number }) => {
            starts.push([state, Date.now() - begin, options.budgetMs]);
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            await new Promise((resolve) => {
                setTimeout(resolve, options.budgetMs ?? STATE_BUDGET_MS);
            });
            inFlight -= 1;

            return notTested(state, "error");
        });

        const check = defaultCheck(ORIGIN, input);

        await vi.advanceTimersByTimeAsync(consentWorstCaseMs(2) + 1);

        const result = await check;

        expect(peak).toBe(2);
        expect(starts).toStrictEqual([
            ["none", 0, STATE_BUDGET_MS],
            ["reject", CONSENT_STAGGER_MS, STATE_BUDGET_MS],
            ["accept", STATE_BUDGET_MS, STATE_BUDGET_MS],
            ["gpc", STATE_BUDGET_MS + CONSENT_STAGGER_MS, STATE_BUDGET_MS],
        ]);
        expect(Object.values(result.diagnostics?.consent ?? {}).map((entry) => [entry["isShortened"], entry["skipped"]])).toStrictEqual(
            Array.from({ length: 4 }, () => [false, undefined]),
        );
    });
});

describe("the consent states of a check with a hosted browser and no value set", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubEnv("BROWSER_WS_ENDPOINT", "wss://browser.example.test/session");
        vi.stubEnv("ENGINE_CONSENT_PARALLEL", "");
        scanSample.mockResolvedValue({ error: "load_failed", ok: false });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        captureState.mockReset();
        scanSample.mockReset();
    });

    it("runs one after another, none beside another and none staggered", async () => {
        const starts: Array<[string, number]> = [];
        let inFlight = 0;
        let peak = 0;
        const begin = Date.now();

        captureState.mockImplementation(async (_origin: string, state: Parameters<typeof notTested>[0]) => {
            starts.push([state, Date.now() - begin]);
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            await new Promise((resolve) => {
                setTimeout(resolve, 10_000);
            });
            inFlight -= 1;

            return notTested(state, "error");
        });

        const check = defaultCheck(ORIGIN, input);

        await vi.advanceTimersByTimeAsync(40_001);
        await check;

        expect(peak).toBe(1);
        expect(starts).toStrictEqual([
            ["none", 0],
            ["reject", 10_000],
            ["accept", 20_000],
            ["gpc", 30_000],
        ]);
    });
});

describe("the consent states of a check on a slow site", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        // The window arithmetic below is about states one after another, which `ENGINE_CONSENT_PARALLEL=1` keeps.
        vi.stubEnv("ENGINE_CONSENT_PARALLEL", "1");
        scanSample.mockResolvedValue({ error: "load_failed", ok: false });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        captureState.mockReset();
        scanSample.mockReset();
    });

    it("gives each state what is left of the window, never more than its own budget, and reports the state that no longer fits as not tested for the time", async () => {
        const budgets: Array<[string, number | undefined]> = [];

        captureState.mockImplementation(async (_origin: string, state: Parameters<typeof notTested>[0], options: { budgetMs?: number }) => {
            budgets.push([state, options.budgetMs]);
            // The slow site: the state takes the whole of what it was given.
            vi.setSystemTime(Date.now() + (options.budgetMs ?? STATE_BUDGET_MS));

            return notTested(state, "error");
        });

        const startedAt = Date.now();
        const result = await defaultCheck(ORIGIN, input);

        expect(budgets).toStrictEqual([
            ["none", STATE_BUDGET_MS],
            ["reject", STATE_BUDGET_MS],
            ["accept", STATE_BUDGET_MS],
        ]);
        // What the fourth state would have had is under the least a state is started with.
        expect(CONSENT_WINDOW_MS - 3 * STATE_BUDGET_MS).toBeLessThan(MIN_STATE_MS);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(3 * STATE_BUDGET_MS);
        expect(result.report).toBeDefined();
    });

    it("shortens a state that starts late to what the window has left, when that is enough to start it", async () => {
        const budgets: number[] = [];
        // The first states use 27, 27 and 20 seconds of their budget: 74 of the 89.5 are gone when the fourth starts.
        const used = [27_000, 27_000, 20_000, 0];

        captureState.mockImplementation(async (_origin: string, state: Parameters<typeof notTested>[0], options: { budgetMs?: number }) => {
            budgets.push(options.budgetMs ?? -1);
            vi.setSystemTime(Date.now() + Math.min(options.budgetMs ?? STATE_BUDGET_MS, used.shift() ?? 0));

            return notTested(state, "error");
        });

        await defaultCheck(ORIGIN, input);

        expect(budgets).toStrictEqual([STATE_BUDGET_MS, STATE_BUDGET_MS, STATE_BUDGET_MS, CONSENT_WINDOW_MS - 74_000]);
        expect(CONSENT_WINDOW_MS - 74_000).toBeGreaterThanOrEqual(MIN_STATE_MS);
    });
});
