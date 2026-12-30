import { describe, expect, it } from "vitest";

import { errorCodeOf, errorField, isKnownRefusalCode } from "../../lunora/lib/failure";

describe("operator failure classification", () => {
    it("treats rate limiting as a known refusal, not an internal failure", () => {
        expect(isKnownRefusalCode("TOO_MANY_REQUESTS")).toBe(true);
        expect(isKnownRefusalCode("RATE_LIMITED")).toBe(true);
        expect(isKnownRefusalCode("internal_error")).toBe(false);
    });

    it("reads an error's code or name without its message, and fields without casting", () => {
        expect(errorCodeOf(new Error("secret text"))).toBe("Error");
        expect(errorCodeOf({ code: "FORBIDDEN", name: "LunoraError" })).toBe("FORBIDDEN");
        expect(errorCodeOf("not an error")).toBe("unknown");
        expect(errorField({ code: "NOT_FOUND" }, "code")).toBe("NOT_FOUND");
        expect(errorField(undefined, "code")).toBeUndefined();
    });
});
