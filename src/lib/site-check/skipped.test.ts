import { describe, expect, it } from "vitest";

import type { NotRunReason } from "@/lib/site-check/http-types";
import { browserStepSchema, consentStateSchema, isSkippedReason, reasonOfError, shouldStopAfter, skippedSchema } from "@/lib/site-check/skipped";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

describe("the reasons a browser step was skipped", () => {
    it("accepts only the closed list of reasons, and only the six known steps", () => {
        expect(skippedSchema.safeParse({ accessibility: "busy", none: "too-large", reject: "rate-limited" }).success).toBe(true);
        expect(skippedSchema.safeParse({ accept: "other-site" }).success).toBe(true);
        expect(skippedSchema.safeParse({}).success).toBe(true);
        expect(skippedSchema.safeParse({ accessibility: "start-page" }).success).toBe(true);
        expect(skippedSchema.safeParse({ performance: "too-large" }).success).toBe(true);
        expect(skippedSchema.safeParse({ none: "browser-unavailable" }).success).toBe(false);
        expect(skippedSchema.safeParse({ none: "any text a visitor makes up" }).success).toBe(false);
        expect(skippedSchema.safeParse({ other: "busy" }).success).toBe(false);
    });

    it("names the browser steps once: the consent states, the accessibility scan and the page speed measurement, nothing else", () => {
        expect(browserStepSchema.options).toStrictEqual([...CONSENT_STATES, "accessibility", "performance"]);
        expect(consentStateSchema.options).toStrictEqual(CONSENT_STATES);
        expect(browserStepSchema.safeParse("accessibility").success).toBe(true);
        expect(browserStepSchema.safeParse("performance").success).toBe(true);
        expect(consentStateSchema.safeParse("accessibility").success).toBe(false);
        expect(consentStateSchema.safeParse("performance").success).toBe(false);
    });

    it("turns the fixed error codes of the server functions into reasons, and anything else into no browser", () => {
        expect(
            ["busy", "rate_limited", "too_large", "browser_unavailable", "not_configured", "something else", undefined].map((code) => reasonOfError(code)),
        ).toStrictEqual(["busy", "rate-limited", "too-large", "browser-unavailable", "browser-unavailable", "browser-unavailable", "browser-unavailable"]);
    });

    it("says a start page that did not load is that, not a missing browser", () => {
        expect(reasonOfError("load_failed")).toBe("start-page");
        expect(isSkippedReason("start-page")).toBe(true);
    });

    it("says the browser sessions of the day or month used up is that, not a missing browser, and stops the steps", () => {
        expect(reasonOfError("budget_exhausted")).toBe("budget-exhausted");
        expect(isSkippedReason("budget-exhausted")).toBe(true);
        expect(skippedSchema.safeParse({ accessibility: "budget-exhausted" }).success).toBe(true);
        expect(shouldStopAfter("budget-exhausted")).toBe(true);
    });

    it("lets the steps go on only after a result that was too large", () => {
        expect(shouldStopAfter("too-large")).toBe(false);
        expect(shouldStopAfter("start-page")).toBe(false);

        const ending: NotRunReason[] = ["busy", "rate-limited", "browser-unavailable"];

        expect(ending.every((reason) => shouldStopAfter(reason))).toBe(true);
    });
});
