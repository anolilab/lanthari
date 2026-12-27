import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import type { CheckInput } from "@/server/engine-server";
import { defaultCheck } from "@/server/engine-server";

/**
 * What a check says when the logged-in step gave no answer: the step ran in this engine and threw or ran out of time, so the login was reached.
 * That differs from a check that never started the step, which says nothing of the login. The browser steps are replaced; the HTTP part
 * of the check finds no site (the host does not resolve) and still answers.
 */

const { scanSample, scanLoggedIn } = vi.hoisted(() => ({ scanSample: vi.fn(), scanLoggedIn: vi.fn() }));

vi.mock(import("@/lib/site-check/a11y/scan-site.server"), () => ({ scanSample }) as never);
vi.mock(import("@/lib/site-check/capture/capture-state"), () => ({ captureState: vi.fn(async () => Promise.reject(new Error("no browser"))) }) as never);
vi.mock(import("@/lib/site-check/start-answer.server"), () => ({ askStartPage: async () => undefined }) as never);
vi.mock(
    import("@/lib/site-check/performance/measure-site.server"),
    async (importOriginal) =>
        ({
            ...(await importOriginal<typeof import("@/lib/site-check/performance/measure-site.server")>()),
            measurePerformance: vi.fn(async () => ({ ok: false })),
        }) as never,
);
vi.mock(import("@/lib/site-check/login/logged-in.server"), () => ({ scanLoggedIn }) as never);

const ORIGIN = "https://login-step.example.test";
const CREDENTIALS = {
    loginUrl: `${ORIGIN}/login`,
    password: "Pw-STEP-TEST-9c2e-secret",
    successCheck: { kind: "url-prefix" as const, value: "/konto" },
    username: "tester@example.com",
};

const inputOf = (login: CheckInput["login"]): CheckInput =>
    ({
        budget: undefined,
        context: areaContext(),
        links: undefined,
        locale: "de",
        ...(login === undefined ? {} : { login }),
        pinned: [],
        rotation: [],
        url: ORIGIN,
    }) as CheckInput;

beforeEach(() => {
    scanSample.mockResolvedValue({ error: "load_failed", ok: false });
});

afterEach(() => {
    scanSample.mockReset();
    scanLoggedIn.mockReset();
});

describe("a check whose logged-in step gave no answer", () => {
    it("says so: unavailable, and that the step ran and did not finish, so the service can tell it from an engine it never reached", async () => {
        scanLoggedIn.mockRejectedValue(new Error("the step ran out of time"));

        const result = await defaultCheck(ORIGIN, inputOf({ credentials: CREDENTIALS, paths: ["/konto"] }));

        expect(scanLoggedIn).toHaveBeenCalledTimes(1);
        expect(result.login).toStrictEqual({ outcome: "unavailable", timedOut: true });
        expect(JSON.stringify(result)).not.toContain(CREDENTIALS.password);
    }, 60_000);

    it("says nothing of the login when the step never started: no login stored, or one that was skipped", async () => {
        const without = await defaultCheck(ORIGIN, inputOf(undefined));
        const skipped = await defaultCheck(ORIGIN, inputOf({ skipped: "paused" }));

        expect(scanLoggedIn).not.toHaveBeenCalled();
        expect(without.login).toBeUndefined();
        expect(skipped.login).toBeUndefined();
    }, 60_000);
});

describe("the tabs of a check", () => {
    it("hands the tabs of the request to the accessibility scan, and nothing when the request has none", async () => {
        await defaultCheck(ORIGIN, { ...inputOf(undefined), tabs: 3 });
        await defaultCheck(ORIGIN, inputOf(undefined));

        expect(scanSample).toHaveBeenNthCalledWith(1, ORIGIN, { tabs: 3 });
        expect(scanSample).toHaveBeenNthCalledWith(2, ORIGIN, { tabs: undefined });
    }, 60_000);
});
