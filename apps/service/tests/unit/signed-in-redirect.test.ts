import { describe, expect, it } from "vitest";

import { signedInTarget } from "../../src/lib/signed-in-redirect";

describe("signedInTarget", () => {
    it("sends a signed-in person from the sign-in and sign-up pages to the dashboard", () => {
        expect(signedInTarget({ hasSession: true, view: "sign-in" })).toBe("/dashboard");
        expect(signedInTarget({ hasSession: true, view: "sign-up" })).toBe("/dashboard");
    });

    it("keeps a person with no session where they are", () => {
        expect(signedInTarget({ hasSession: false, view: "sign-in" })).toBeUndefined();
    });

    it("leaves the other auth pages alone", () => {
        for (const view of ["sign-out", "forgot-password", "reset-password", "accept-invitation", "organizations", "two-factor"]) {
            expect(signedInTarget({ hasSession: true, view })).toBeUndefined();
        }
    });

    it("goes to the address the person was on the way to, when it is a path of this site", () => {
        expect(signedInTarget({ hasSession: true, redirectTo: "/sites/abc?tab=runs", view: "sign-in" })).toBe("/sites/abc?tab=runs");
    });

    it.each(["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", "dashboard"])("ignores a redirectTo of %j and goes to the dashboard", (redirectTo) => {
        expect(signedInTarget({ hasSession: true, redirectTo, view: "sign-in" })).toBe("/dashboard");
    });

    it("stays put when the app's own redirect says the server refused this session, so the two pages cannot bounce the person", () => {
        expect(signedInTarget({ hasSession: true, reason: "refused", redirectTo: "/dashboard", view: "sign-in" })).toBeUndefined();
    });
});
