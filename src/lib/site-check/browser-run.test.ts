import { describe, expect, it } from "vitest";

import type { StepAnswer } from "@/lib/site-check/browser-run";
import { runBrowserSteps } from "@/lib/site-check/browser-run";
import type { BrowserStep } from "@/lib/site-check/skipped";

/** A fake call: it answers each step from a table and records the order. Nothing here opens a browser. */
const run = async (answers: Partial<Record<BrowserStep, StepAnswer | "throws">>) => {
    const calls: BrowserStep[] = [];
    const steps: number[] = [];
    const outcome = await runBrowserSteps(
        async (step) => {
            calls.push(step);

            const answer = answers[step] ?? { ok: true as const, ticket: `ticket-${step}` };

            return answer === "throws" ? undefined : answer;
        },
        (index) => {
            steps.push(index);
        },
    );

    return { calls, outcome, steps };
};

describe("the browser steps of a check", () => {
    it("asks for the four consent states, then the accessibility scan and the page speed measurement, and keeps every ticket", async () => {
        const { calls, outcome, steps } = await run({});

        expect(calls).toStrictEqual(["none", "reject", "accept", "gpc", "accessibility", "performance"]);
        expect(outcome.tickets).toStrictEqual({
            accept: "ticket-accept",
            accessibility: "ticket-accessibility",
            gpc: "ticket-gpc",
            none: "ticket-none",
            performance: "ticket-performance",
            reject: "ticket-reject",
        });
        expect(outcome.skipped).toStrictEqual({});
        expect(steps.at(-1)).toBe(6);
    });

    it("stops at a refusal, gives the states that were not tried the same reason, and still tries the accessibility scan", async () => {
        const { calls, outcome } = await run({ reject: { error: "busy", ok: false } });

        expect(calls).toStrictEqual(["none", "reject", "accessibility", "performance"]);
        expect(outcome.tickets.none).toBe("ticket-none");
        expect(outcome.skipped).toStrictEqual({ accept: "busy", gpc: "busy", reject: "busy" });
    });

    it("says rate limited and too large for what they are, and goes on after a result that was too large", async () => {
        const limited = await run({ none: { error: "rate_limited", ok: false } });
        const large = await run({ reject: { error: "too_large", ok: false } });

        expect(limited.calls).toStrictEqual(["none", "accessibility", "performance"]);
        expect(limited.outcome.skipped).toStrictEqual({ accept: "rate-limited", gpc: "rate-limited", none: "rate-limited", reject: "rate-limited" });
        expect(large.calls).toStrictEqual(["none", "reject", "accept", "gpc", "accessibility", "performance"]);
        expect(large.outcome.skipped).toStrictEqual({ reject: "too-large" });
    });

    it("stops after a missing browser or a failed call without naming a reason, so the report says no browser", async () => {
        const gone = await run({ none: { error: "browser_unavailable", ok: false } });
        const failed = await run({ none: "throws" });

        for (const { calls, outcome } of [gone, failed]) {
            expect(calls).toStrictEqual(["none", "accessibility", "performance"]);
            expect(outcome.skipped).toStrictEqual({});
        }
    });

    it("says the start page did not load when the accessibility scan could not read it, and gives the consent states no reason of that kind", async () => {
        const { calls, outcome } = await run({ accessibility: { error: "load_failed", ok: false } });

        expect(calls).toStrictEqual(["none", "reject", "accept", "gpc", "accessibility", "performance"]);
        expect(outcome.skipped).toStrictEqual({ accessibility: "start-page" });
        expect(outcome.tickets.accessibility).toBeUndefined();
        expect(outcome.tickets.none).toBe("ticket-none");
    });

    it("keeps the reason of a refused accessibility scan", async () => {
        const { outcome } = await run({ accessibility: { error: "rate_limited", ok: false } });

        expect(outcome.skipped).toStrictEqual({ accessibility: "rate-limited" });
        expect(outcome.tickets.accessibility).toBeUndefined();
    });

    it("tries the page speed measurement after a refused accessibility scan and keeps the reason of a measurement that was refused", async () => {
        const { calls, outcome } = await run({ accessibility: { error: "busy", ok: false }, performance: { error: "rate_limited", ok: false } });

        expect(calls.at(-1)).toBe("performance");
        expect(outcome.skipped).toStrictEqual({ accessibility: "busy", performance: "rate-limited" });
        expect(outcome.tickets.performance).toBeUndefined();
        expect(outcome.tickets.none).toBe("ticket-none");
    });
});
