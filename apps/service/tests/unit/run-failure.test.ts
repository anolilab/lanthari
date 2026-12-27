import { describe, expect, it } from "vitest";

import { isOurFailure } from "../../lunora/lib/run-failure";

describe("which failed checks give the allowance back", () => {
    it("gives it back when the engine could not run or answered badly", () => {
        for (const code of ["engine_bad_response", "engine_error", "engine_unavailable", "engine_unconfigured"]) {
            expect(isOurFailure(code), code).toBe(true);
        }
    });

    it("keeps it when the website, its address or running out of time caused the failure", () => {
        for (const code of ["engine_refused", "engine_timeout", "site_unreachable", "timeout"]) {
            expect(isOurFailure(code), code).toBe(false);
        }
    });

    it("keeps it for a code it does not know and for none", () => {
        expect(isOurFailure("something_new")).toBe(false);
        expect(isOurFailure(undefined)).toBe(false);
        expect(isOurFailure(null)).toBe(false);
    });
});
