import { createAuthClient } from "better-auth/react";
import { describe, expect, it } from "vitest";

/**
 * The reset form of the sign-in kit posted to `/forget-password`, which better-auth 1.7 no longer serves: every request for a reset
 * answered 404 and the form said "Something went wrong". The client turns a method name into a path, so the name is the route:
 * `requestPasswordReset` posts to `/request-password-reset`, the route better-auth serves (and the one the captcha list names).
 */
const pathOf = async (call: (client: ReturnType<typeof createAuthClient>) => Promise<unknown>): Promise<string> => {
    let path = "";
    const client = createAuthClient({
        baseURL: "https://lanthari.test",
        fetchOptions: {
            customFetchImpl: async (input: RequestInfo | URL) => {
                path = new URL(typeof input === "string" || input instanceof URL ? input : input.url).pathname;

                return new Response(JSON.stringify({ status: true }), { headers: { "content-type": "application/json" } });
            },
        },
    });

    await call(client);

    return path;
};

describe("the password reset call", () => {
    it("posts to the route better-auth serves", async () => {
        expect(await pathOf(async (client) => client.requestPasswordReset({ email: "a@b.test" }))).toBe("/api/auth/request-password-reset");
    });

    it("the retired name would have posted to a route that answers 404", async () => {
        expect(await pathOf(async (client) => (client as unknown as { forgetPassword: (input: { email: string }) => Promise<unknown> }).forgetPassword({ email: "a@b.test" }))).toBe("/api/auth/forget-password");
    });
});
