import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CHECK_HEADER_NAME, checkHeaderGrant } from "@/lib/site-check/check-header";
import type { LoginCredentials, LoginOutcome } from "@/lib/site-check/login/types";
import { LENGTH_HEADER, LENGTH_SIGNATURE_HEADER, signBody, SIGNATURE_HEADER, signLength, TIMESTAMP_HEADER } from "@/server/engine-auth";
import { createEngineServer } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * The secret header on `POST /login-test`: who may send it, what is refused, where the login's browser page may send it (the grant the test runs inside), and that its value is in
 * nothing the engine answers. The value is made up; the login itself is a fake, so no browser opens and no site is reached.
 */

/** The step that logs in is replaced, so no browser opens: it records the grant the engine's own default login test (`defaultLoginTest`) runs it in. */
const { scanLoggedIn } = vi.hoisted(() => ({ scanLoggedIn: vi.fn() }));

vi.mock(
    import("@/lib/site-check/login/logged-in.server"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/site-check/login/logged-in.server")>()), scanLoggedIn }) as never,
);

const SECRET = "engine-secret-with-more-than-thirty-two-characters";
const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";
const ORIGIN = "https://example.test";
const FIELD = { name: CHECK_HEADER_NAME, value: VALUE };
const CREDENTIALS = {
    loginUrl: `${ORIGIN}/login`,
    password: "Pw-ENGINE-TEST-5b1d-secret",
    successCheck: { kind: "url-prefix", value: "/konto" },
    username: "tester@example.com",
};

interface Granted {
    other: string | undefined;
    plain: string | undefined;
    site: string | undefined;
    twin: string | undefined;
}

/** What the grant of the running login test allows, address by address. Empty when the test runs outside a grant. */
const granted: Granted[] = [];
let outcome: () => LoginOutcome = () => "ok";

const loginTest = vi.fn(async (origin: string, _credentials: LoginCredentials): Promise<LoginOutcome> => {
    const grant = checkHeaderGrant();

    granted.push({
        other: grant?.headerFor("https://other.test/")?.value,
        plain: grant?.headerFor("http://example.test/")?.value,
        site: grant?.headerFor(`${origin}/login`)?.value,
        twin: grant?.headerFor("https://www.example.test/login")?.value,
    });

    return outcome();
});

const signed = createEngineServer(async () => ({ report: { ok: "report" }, startLoaded: true }), { loginTest, resolve: publicResolver, secrets: [SECRET] });
const open = createEngineServer(async () => ({ report: { ok: "report" }, startLoaded: true }), { loginTest, resolve: publicResolver, secrets: [] });

const base = (server: ReturnType<typeof createEngineServer>): string => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

const post = async (server: ReturnType<typeof createEngineServer>, body: unknown, isSigned = true): Promise<{ status: number; text: string }> => {
    const text = JSON.stringify(body);
    const timestamp = String(Date.now());
    const response = await fetch(`${base(server)}/login-test`, {
        body: text,
        headers: {
            "content-type": "application/json",
            ...(isSigned
                ? {
                      [LENGTH_HEADER]: String(Buffer.byteLength(text)),
                      [LENGTH_SIGNATURE_HEADER]: signLength(SECRET, timestamp, Buffer.byteLength(text)),
                      [SIGNATURE_HEADER]: signBody(SECRET, timestamp, Buffer.from(text)),
                      [TIMESTAMP_HEADER]: timestamp,
                  }
                : {}),
        },
        method: "POST",
    });

    return { status: response.status, text: await response.text() };
};

beforeAll(async () => {
    await Promise.all([signed, open].map(async (server) => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))));
});

afterAll(async () => {
    await Promise.all([signed, open].map(async (server) => new Promise((resolve) => server.close(resolve))));
});

beforeEach(() => {
    granted.length = 0;
    loginTest.mockClear();
    outcome = () => "ok";
});

describe("the engine's own login test", () => {
    const seen: { other: string | undefined; site: string | undefined }[] = [];
    const real = createEngineServer(async () => ({ report: {}, startLoaded: true }), { resolve: publicResolver, secrets: [SECRET] });

    beforeAll(async () => new Promise<void>((resolve) => void real.listen(0, "127.0.0.1", resolve)));
    afterAll(async () => new Promise((resolve) => void real.close(resolve)));

    it("runs the logged-in step inside the grant of the request's header, and inside none without one", async () => {
        scanLoggedIn.mockImplementation(async () => {
            const grant = checkHeaderGrant();

            seen.push({ other: grant?.headerFor("https://other.test/")?.value, site: grant?.headerFor(`${ORIGIN}/login`)?.value });

            return { outcome: "ok", pages: [] };
        });

        const withHeader = await post(real, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN });
        const without = await post(real, { credentials: CREDENTIALS, url: ORIGIN });

        expect(JSON.parse(withHeader.text)).toStrictEqual({ outcome: "ok" });
        expect(JSON.parse(without.text)).toStrictEqual({ outcome: "ok" });
        expect(seen).toStrictEqual([
            { other: undefined, site: VALUE },
            { other: undefined, site: undefined },
        ]);
        expect(scanLoggedIn).toHaveBeenCalledWith(ORIGIN, expect.objectContaining({ paths: [] }));
    });

    it("answers `unavailable` when the step throws, and no grant outlives the request", async () => {
        scanLoggedIn.mockImplementation(async () => {
            throw new Error(`browser failed with ${VALUE}`);
        });

        const { status, text } = await post(real, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN });

        expect(status).toBe(200);
        expect(JSON.parse(text)).toStrictEqual({ outcome: "unavailable" });
        expect(text).not.toContain(VALUE);
        expect(checkHeaderGrant()).toBeUndefined();
    });
});

describe("the check header on POST /login-test", () => {
    it("runs the login inside a grant for the site's own https origin and its www twin, and no other address", async () => {
        const { status, text } = await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN });

        expect(status).toBe(200);
        expect(JSON.parse(text)).toStrictEqual({ outcome: "ok" });
        expect(granted).toStrictEqual([{ other: undefined, plain: undefined, site: VALUE, twin: VALUE }]);
        // The grant ends with the test: nothing after it, not even in the same process, can read it.
        expect(checkHeaderGrant()).toBeUndefined();
    });

    it("runs the login with no grant when the request carries no header, and a later request never inherits an earlier one's", async () => {
        await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN });
        await post(signed, { credentials: CREDENTIALS, url: ORIGIN });
        await post(signed, { checkHeader: undefined, credentials: CREDENTIALS, url: ORIGIN });

        expect(granted).toStrictEqual([
            { other: undefined, plain: undefined, site: VALUE, twin: VALUE },
            { other: undefined, plain: undefined, site: undefined, twin: undefined },
            { other: undefined, plain: undefined, site: undefined, twin: undefined },
        ]);
    });

    it.each([
        ["a value that is too short", { name: CHECK_HEADER_NAME, value: "a".repeat(31) }],
        ["a value that is too long", { name: CHECK_HEADER_NAME, value: "a".repeat(65) }],
        ["a value with a character outside the alphabet", { name: CHECK_HEADER_NAME, value: `${VALUE}!` }],
        ["another name", { name: "X-Other", value: VALUE }],
        ["no value", { name: CHECK_HEADER_NAME }],
        ["null", null],
        ["a string", VALUE],
    ])("refuses %s with a 400 that repeats nothing, and does not log in", async (_label, sent) => {
        const { status, text } = await post(signed, { checkHeader: sent, credentials: CREDENTIALS, url: ORIGIN });

        expect(status).toBe(400);
        expect(text).toBe('{"error":"bad_request"}');
        expect(text).not.toContain(VALUE);
        expect(text).not.toContain("Other");
        expect(loginTest).not.toHaveBeenCalled();
    });

    it("refuses the header together with a flag that follows robots.txt, which is the free check's, and does not log in", async () => {
        for (const respectRobots of [true, "true", 1, {}]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const { status, text } = await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, respectRobots, url: ORIGIN });

            expect(status, JSON.stringify(respectRobots)).toBe(400);
            expect(text).toBe('{"error":"bad_request"}');
            expect(text).not.toContain(VALUE);
        }

        expect(loginTest).not.toHaveBeenCalled();
    });

    it("takes the header with the flag off, and the flag without the header as before, and gives the second no grant", async () => {
        expect((await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, respectRobots: false, url: ORIGIN })).status).toBe(200);
        expect((await post(signed, { credentials: CREDENTIALS, respectRobots: true, url: ORIGIN })).status).toBe(200);
        expect(granted.map(({ site }) => site)).toStrictEqual([VALUE, undefined]);
    });

    it("is refused by an engine without a secret with a 503 before anything is read, the password and the value alike, and does not log in", async () => {
        const { status, text } = await post(open, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN }, false);

        expect(status).toBe(503);
        expect(text).toBe('{"error":"engine_secret_required"}');
        expect(text).not.toContain(VALUE);
        expect(loginTest).not.toHaveBeenCalled();
    });

    it("is refused without a signature by an engine that has a secret, and does not log in", async () => {
        const { status, text } = await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN }, false);

        expect(status).toBe(401);
        expect(text).not.toContain(VALUE);
        expect(loginTest).not.toHaveBeenCalled();
    });

    it("does not give a private address the header: the name is refused before the login runs", async () => {
        const inside = createEngineServer(async () => ({ report: {}, startLoaded: true }), {
            loginTest,
            resolve: async () => [{ address: "10.0.0.1" }],
            secrets: [SECRET],
        });

        await new Promise<void>((resolve) => void inside.listen(0, "127.0.0.1", resolve));

        try {
            const { status, text } = await post(inside, { checkHeader: FIELD, credentials: CREDENTIALS, url: "https://points-inside.example.test" });

            expect(status).toBe(400);
            expect(text).not.toContain(VALUE);
            expect(loginTest).not.toHaveBeenCalled();
        } finally {
            await new Promise((resolve) => void inside.close(resolve));
        }
    });

    it("answers a fixed code only, with the value cut out of an answer that somehow quoted it", async () => {
        outcome = () => `unavailable ${VALUE}` as LoginOutcome;

        const { status, text } = await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN });

        expect(status).toBe(200);
        expect(text).not.toContain(VALUE);
    });

    it("answers an error that carries the value with a name only", async () => {
        loginTest.mockImplementationOnce(async () => {
            throw new Error(`login failed: ${CHECK_HEADER_NAME}: ${VALUE}`);
        });

        const { status, text } = await post(signed, { checkHeader: FIELD, credentials: CREDENTIALS, url: ORIGIN });

        expect(status).toBe(500);
        expect(JSON.parse(text)).toStrictEqual({ error: "engine_error", name: "Error" });
        expect(text).not.toContain(VALUE);
    });
});
