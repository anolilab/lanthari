import { afterEach, describe, expect, it, vi } from "vitest";

import { addressPolicyOf } from "@/lib/public-url/url";
import { BROWSER_STEPS } from "@/lib/site-check/skipped";
import { browserSteps } from "@/server/browser-steps";

/**
 * What the browser steps hand to each step: the policy when there is one, and exactly the arguments they always passed when there is none. The
 * steps themselves are replaced; they are covered where they live.
 */

const { askStartPage, captureState, measurePerformance, scanLoggedIn, scanSample } = vi.hoisted(() => ({
    askStartPage: vi.fn(),
    captureState: vi.fn(),
    measurePerformance: vi.fn(),
    scanLoggedIn: vi.fn(),
    scanSample: vi.fn(),
}));

vi.mock(import("@/lib/site-check/a11y/scan-site.server"), () => ({ scanSample }) as never);
vi.mock(import("@/lib/site-check/capture/capture-state"), () => ({ captureState }) as never);
vi.mock(import("@/lib/site-check/start-answer.server"), () => ({ askStartPage }) as never);
vi.mock(
    import("@/lib/site-check/login/logged-in.server"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/site-check/login/logged-in.server")>()), scanLoggedIn }) as never,
);
vi.mock(
    import("@/lib/site-check/performance/measure-site.server"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/site-check/performance/measure-site.server")>()), measurePerformance }) as never,
);

const ORIGIN = "https://steps.example.test";
const LOGIN = {
    credentials: { loginUrl: `${ORIGIN}/login`, password: "pw", successCheck: { kind: "url-prefix" as const, value: "/konto" }, username: "tester" },
    paths: ["/konto"],
};
const POLICY = addressPolicyOf(["localhost:3000"]);

const run = async (policy?: typeof POLICY): Promise<void> => {
    await browserSteps(ORIGIN, { login: LOGIN, pinned: ["/kontakt"], tabs: 2 }, { policy, secret: "a-secret" });
};

afterEach(() => {
    vi.resetAllMocks();
});

describe("browserSteps", () => {
    it("opens no browser and reaches the site no more when the start page asked to be left alone, and says so for every step", async () => {
        askStartPage.mockResolvedValue("rate-limited");

        const result = await browserSteps(ORIGIN, { login: LOGIN, pinned: [], tabs: 2 }, { policy: POLICY, secret: "a-secret" });

        expect(askStartPage).toHaveBeenCalledExactlyOnceWith(ORIGIN, { policy: POLICY });
        expect(captureState).not.toHaveBeenCalled();
        expect(scanSample).not.toHaveBeenCalled();
        expect(scanLoggedIn).not.toHaveBeenCalled();
        expect(measurePerformance).not.toHaveBeenCalled();
        expect(result.tickets).toStrictEqual({});
        expect(result.skipped).toStrictEqual(Object.fromEntries(BROWSER_STEPS.map((step) => [step, "rate-limited"])));
    });

    it("says the start page redirects too often for every step when it loops", async () => {
        askStartPage.mockResolvedValue("redirects");

        const result = await browserSteps(ORIGIN, { pinned: [] }, { secret: "a-secret" });

        expect(captureState).not.toHaveBeenCalled();
        expect(result.skipped).toStrictEqual(Object.fromEntries(BROWSER_STEPS.map((step) => [step, "redirects"])));
    });

    it("hands the policy to every step that reaches the site", async () => {
        await run(POLICY);

        expect(captureState).toHaveBeenCalled();

        for (const call of captureState.mock.calls) {
            expect(call[2]).toMatchObject({ policy: POLICY, refuseFrames: true });
        }

        expect(scanSample).toHaveBeenCalledExactlyOnceWith(ORIGIN, { screenshots: undefined, tabs: 2 }, { policy: POLICY });
        expect(scanLoggedIn).toHaveBeenCalledExactlyOnceWith(ORIGIN, LOGIN, { policy: POLICY });
        expect(measurePerformance).toHaveBeenCalledExactlyOnceWith(ORIGIN, ["/kontakt"], { budgetMs: expect.any(Number) as unknown, policy: POLICY });
    }, 60_000);

    it("calls every step with exactly the arguments it always had when there is no policy", async () => {
        await run();

        for (const call of captureState.mock.calls) {
            expect(Object.keys(call[2] as object)).toStrictEqual(["budgetMs", "refuseFrames"]);
        }

        expect(scanSample).toHaveBeenCalledExactlyOnceWith(ORIGIN, { screenshots: undefined, tabs: 2 });
        expect(scanLoggedIn).toHaveBeenCalledExactlyOnceWith(ORIGIN, LOGIN);
        expect(measurePerformance).toHaveBeenCalledExactlyOnceWith(ORIGIN, ["/kontakt"], { budgetMs: expect.any(Number) as unknown });
    }, 60_000);

    it("holds the pages of the sample and the pinned pages to the test of the file when the check follows robots.txt, and only then", async () => {
        await browserSteps(
            ORIGIN,
            { isPathAllowed: (path) => path !== "/privat", pinned: ["/kontakt", "/privat"], tabs: 2 },
            { policy: POLICY, secret: "a-secret" },
        );

        expect(scanSample).toHaveBeenCalledExactlyOnceWith(
            ORIGIN,
            { screenshots: undefined, tabs: 2 },
            { policy: POLICY, respectRobots: { isDocumentAllowed: expect.any(Function) as unknown } },
        );
        expect(measurePerformance).toHaveBeenCalledExactlyOnceWith(ORIGIN, ["/kontakt"], {
            budgetMs: expect.any(Number) as unknown,
            isDocumentAllowed: expect.any(Function) as unknown,
            policy: POLICY,
        });

        // The consent states, the sample and the page speed measurement hold the documents the browser requests to the file of their host: one test, the same one, for all of them.
        const book = (measurePerformance.mock.calls[0]?.[2] as { isDocumentAllowed: unknown }).isDocumentAllowed;

        expect(captureState.mock.calls.length).toBeGreaterThan(0);
        expect((scanSample.mock.calls[0]?.[2] as { respectRobots: { isDocumentAllowed: unknown } }).respectRobots.isDocumentAllowed).toBe(book);

        for (const call of captureState.mock.calls) {
            expect((call[2] as { isDocumentAllowed: unknown }).isDocumentAllowed).toBe(book);
        }
    }, 60_000);
});
