import { beforeEach, describe, expect, it, vi } from "vitest";

import { captchaHeaders, setCaptchaToken } from "../../lunora/auth-ui/core";

/**
 * The auth client attaches the single-use CAPTCHA token to the requests the server guards and to no other: a session read in the background must not spend the token the
 * sign-in the visitor clicks next needs. The client is built here with a stand-in for the factory, so the test holds the `onRequest` the app gives it.
 */

const { options } = vi.hoisted(() => ({ options: { current: undefined as { fetchOptions: { onRequest: (context: { headers: Headers; url?: string | URL }) => void } } | undefined } }));

vi.mock(import("@lunora/auth/plugins/client"), () => ({
    createLunoraAuthClient: (_factory: unknown, given: NonNullable<typeof options.current>) => {
        options.current = given;

        return {};
    },
}));
vi.mock(import("../../lunora/auth-ui/core"), async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lunora/auth-ui/core")>()), registerAuthClientPlugins: vi.fn() }));

const send = async (url: string | URL | undefined): Promise<Headers> => {
    await import("../../lunora/auth-ui/client");

    const headers = new Headers();

    options.current?.fetchOptions.onRequest({ headers, ...(url !== undefined && { url }) });

    return headers;
};

describe("the auth client's onRequest", () => {
    beforeEach(() => {
        setCaptchaToken(undefined);
    });

    it("leaves the token for the sign-in when a request to a route the server does not guard comes first", async () => {
        setCaptchaToken("solved");

        const session = await send(new URL("https://lanthari.test/api/auth/get-session"));

        expect(session.get("x-captcha-response")).toBeNull();
        expect(captchaHeaders()).toStrictEqual({ "x-captcha-response": "solved" });
    });

    it.each([
        ["a URL", new URL("https://lanthari.test/api/auth/sign-in/email")],
        ["a string", "https://lanthari.test/api/auth/sign-up/email?x=1"],
        ["the password reset", "https://lanthari.test/api/auth/request-password-reset"],
    ])("sends the token with a request to a guarded route, given as %s, and only once", async (_name, url) => {
        setCaptchaToken("solved");

        expect((await send(url)).get("x-captcha-response")).toBe("solved");
        expect((await send(url)).get("x-captcha-response")).toBeNull();
    });

    it("takes the token for a request that carries no address, as the kit documents, and then has none to send", async () => {
        setCaptchaToken("solved");

        expect((await send(undefined)).get("x-captcha-response")).toBe("solved");
        expect((await send("https://lanthari.test/api/auth/sign-in/email")).get("x-captcha-response")).toBeNull();
    });
});
