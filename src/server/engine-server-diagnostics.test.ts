import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MIN_STATE_MS, STATE_BUDGET_MS } from "@/lib/site-check/capture/state-budget";
import { notTested } from "@/lib/site-check/capture/state-result";
import { areaContext } from "@/lib/site-check/legal-area";
import type { Check, CheckInput, EngineServerOptions } from "@/server/engine-server";
import { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, createEngineServer, defaultCheck } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * What the engine reports of where a check's time went (`diagnostics` of the answer): durations, counts, reason codes and the limits in force, on
 * a clock the test moves. Nothing of the site: not its name, not a word of its pages.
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

const HOST = "timings-fixture.example.test";
const ORIGIN = `https://${HOST}`;
const input = { budget: undefined, context: areaContext(), links: undefined, locale: "de", pinned: [], rotation: [], url: ORIGIN } as CheckInput;

type StateName = Parameters<typeof notTested>[0];

/** Each state takes the time the test gives it, up to the budget it was started with, as a slow site does. */
const slowStates = (used: ReadonlyArray<number>): Array<[string, number]> => {
    const started: Array<[string, number]> = [];
    const left = [...used];

    captureState.mockImplementation(async (_origin: string, state: StateName, options: { budgetMs?: number }) => {
        started.push([state, options.budgetMs ?? -1]);
        vi.setSystemTime(Date.now() + Math.min(options.budgetMs ?? STATE_BUDGET_MS, left.shift() ?? 0));

        return notTested(state, "error");
    });

    return started;
};

describe("the diagnostics of a check", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        // The clock moves with each state, which is how states one after another take time.
        vi.stubEnv("ENGINE_CONSENT_PARALLEL", "1");
        scanSample.mockResolvedValue({ error: "load_failed", ok: false });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        captureState.mockReset();
        scanSample.mockReset();
    });

    it("holds the limits in force, a span per phase, the four states, the memory, the reasons and the share of the check's time", async () => {
        slowStates([10_000, 11_000, 12_000, 9000]);

        const { diagnostics } = await defaultCheck(ORIGIN, input);

        expect(diagnostics).toBeDefined();
        expect(diagnostics?.limits).toStrictEqual({ AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, MIN_STATE_MS, STATE_BUDGET_MS });
        expect(diagnostics?.timeline.map((span) => span.phase)).toStrictEqual(
            expect.arrayContaining([
                "accessibility",
                "after-browser",
                "browser-steps",
                "consent",
                "consent:accept",
                "consent:gpc",
                "consent:none",
                "consent:reject",
                "dns",
                "http-scan",
                "page-speed",
                "report-build",
            ]),
        );
        expect(diagnostics?.consent.none).toStrictEqual({
            budgetMs: STATE_BUDGET_MS,
            durationMs: 10_000,
            isShortened: false,
            offsetMs: 0,
            outcome: "error",
            startMs: 0,
            waitsCutShort: 0,
        });
        expect(diagnostics?.consent.reject).toMatchObject({ budgetMs: STATE_BUDGET_MS, durationMs: 11_000, isShortened: false, startMs: 10_000 });
        expect(diagnostics?.consent.gpc).toMatchObject({ durationMs: 9000, startMs: 33_000 });
        expect(diagnostics?.totalMs).toBeGreaterThanOrEqual(42_000);
        expect(diagnostics?.usedShareOfLimit).toBeCloseTo((diagnostics?.totalMs ?? 0) / CHECK_LIMIT_MS, 5);
        expect(diagnostics?.headroomMs).toBe(CHECK_LIMIT_MS - (diagnostics?.totalMs ?? 0));
        expect(diagnostics?.memory.maxRssBytes).toBeGreaterThanOrEqual(diagnostics?.memory.startRssBytes ?? Infinity);
        // The two accessibility rows that state a method, counted apart from the rows the unreachable site and the missing browser leave; no row is left without a code.
        expect(diagnostics?.reasons["not-tested"]).toMatchObject({ "browser-unavailable": expect.any(Number) as unknown, "method-note": 2 });
        expect(diagnostics?.reasons["not-tested"]).not.toHaveProperty("(no-code)");
    });

    it("records a state that was shortened to what the window had left, with the budget it started with", async () => {
        // 74 of the 89.5 seconds are gone when the fourth state starts.
        const started = slowStates([27_000, 27_000, 20_000, 0]);

        const { diagnostics } = await defaultCheck(ORIGIN, input);

        expect(started.at(-1)).toStrictEqual(["gpc", CONSENT_WINDOW_MS - 74_000]);
        expect(diagnostics?.consent.gpc).toMatchObject({ budgetMs: CONSENT_WINDOW_MS - 74_000, isShortened: true, offsetMs: 74_000 });
        expect(diagnostics?.consent.accept).toMatchObject({ budgetMs: STATE_BUDGET_MS, isShortened: false });
    });

    it("records a state that was not started for the time, with the reason code, and no span for it", async () => {
        slowStates([27_000, 27_000, 27_000]);

        const { diagnostics } = await defaultCheck(ORIGIN, input);

        expect(diagnostics?.consent.gpc).toStrictEqual({ budgetMs: 0, isShortened: false, offsetMs: 81_000, skipped: "deadline", waitsCutShort: 0 });
        expect(diagnostics?.timeline.map((span) => span.phase)).not.toContain("consent:gpc");
    });

    it("says that a state was not started when the browser steps stopped before it", async () => {
        captureState.mockImplementation(async (_origin: string, state: StateName) => notTested(state, "browser-unavailable"));

        const { diagnostics } = await defaultCheck(ORIGIN, input);

        expect(diagnostics?.consent.none).toMatchObject({ outcome: "browser-unavailable" });
        expect(diagnostics?.consent.reject).toStrictEqual({ skipped: "not-started", waitsCutShort: 0 });
    });

    it("holds nothing of the site: not its name, not a word of its pages", async () => {
        slowStates([10_000, 10_000, 10_000, 10_000]);

        const { diagnostics } = await defaultCheck(ORIGIN, input);
        const json = JSON.stringify(diagnostics);

        expect(json).not.toContain(HOST);
        expect(json).not.toContain("timings-fixture");
        expect(json).not.toContain("example.test");
        expect(json).not.toContain("https://");
    });
});

describe("the answer of the engine", () => {
    /** Starts an engine with `check` and the batch scan, posts `body` to `route`, and gives the answer. */
    const answerOf = async (route: string, body: unknown, check: Check, options: EngineServerOptions = {}): Promise<unknown> => {
        const server = createEngineServer(check, { ...options, resolve: publicResolver, secrets: [] });

        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        try {
            const address = server.address();
            const port = typeof address === "object" && address !== null ? address.port : 0;
            const response = await fetch(`http://127.0.0.1:${String(port)}${route}`, {
                body: JSON.stringify(body),
                headers: { "content-type": "application/json" },
                method: "POST",
            });

            return await response.json();
        } finally {
            await new Promise((resolve) => {
                server.close(resolve);
            });
        }
    };
    const checked = async (check: Check): Promise<unknown> => answerOf("/check", { locale: "de", url: "https://example.com" }, check);

    it("carries the diagnostics next to the report, and not inside it", async () => {
        const answer = await checked(async () => {
            return { diagnostics: { totalMs: 7 } as never, report: { ok: "report" }, startLoaded: true };
        });

        expect(answer).toMatchObject({ diagnostics: { totalMs: 7 }, report: { ok: "report" } });
        expect((answer as { report: object }).report).toStrictEqual({ ok: "report" });
    });

    it("has no diagnostics field when the check made none", async () => {
        const answer = await checked(async () => {
            return { report: { ok: "report" }, startLoaded: true };
        });

        expect(answer).not.toHaveProperty("diagnostics");
    });

    it("carries the diagnostics of a batch next to its pages, and not inside them", async () => {
        const answer = (await answerOf(
            "/accessibility",
            { origin: "https://example.com", pages: ["https://example.com/"] },
            async () => ({ report: {}, startLoaded: true }),
            { accessibility: async () => ({ attempted: [ORIGIN], ok: true, scan: { pages: [{ url: `${ORIGIN}/` }] } }) as never },
        )) as { diagnostics?: { timeline: Array<{ phase: string }> }; pages: object[] };

        expect(answer.diagnostics?.timeline.map((span) => span.phase)).toStrictEqual(["accessibility"]);
        expect(answer.diagnostics).toHaveProperty("memory");
        expect(answer.diagnostics).toHaveProperty("totalMs");
        expect(answer.pages).toHaveLength(1);
    });
});
