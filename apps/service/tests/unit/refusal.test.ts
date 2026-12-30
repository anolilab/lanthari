import { describe, expect, it } from "vitest";

import { planLimitError, rateLimitedError, REFUSAL_STATUS } from "../../lunora/lib/refusal";

describe("refusals", () => {
    it("a plan limit is a 402 under its own code", () => {
        const error = planLimitError("the plan allows 1 site(s)");

        expect(error).toMatchObject({ code: "PLAN_LIMIT", message: "the plan allows 1 site(s)", status: 402 });
    });

    it("asking again too soon is a 429 under its own code", () => {
        expect(rateLimitedError("wait half a minute")).toMatchObject({ code: "RATE_LIMITED", status: 429 });
    });

    it("neither is a server error", () => {
        for (const status of Object.values(REFUSAL_STATUS)) {
            expect(status).toBeGreaterThanOrEqual(400);
            expect(status).toBeLessThan(500);
        }
    });
});
