import { describe, expect, it } from "vitest";

import { isSignedOutError } from "../../src/lib/signed-out";

describe("isSignedOutError", () => {
    it.each(["UNAUTHORIZED", "FORBIDDEN", "FORBIDDEN_SHARD", "UNAUTHENTICATED"])("treats %s as a caller with no session", (code) => {
        expect(isSignedOutError(code)).toBe(true);
    });

    it.each([undefined, "", "NOT_FOUND", "RATE_LIMITED", "BAD_REQUEST", "forbidden", "TOKEN_EXPIRED"])("does not treat %s as signed out", (code) => {
        expect(isSignedOutError(code)).toBe(false);
    });
});
