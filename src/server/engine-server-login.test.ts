import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import type { LoginCredentials, LoginOutcome } from "@/lib/site-check/login/types";
import { LENGTH_HEADER, LENGTH_SIGNATURE_HEADER, signBody, SIGNATURE_HEADER, signLength, TIMESTAMP_HEADER } from "@/server/engine-auth";
import type { Check } from "@/server/engine-server";
import { createEngineServer, parseInput } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * The login in the engine's requests: its shape, who may send one, and what comes back. The engine carries the password only from the
 * request body to the logged-in step; these tests hold it to that at the edge.
 */

const SECRET = "engine-secret-with-more-than-thirty-two-characters";
const PASSWORD = "Pw-ENGINE-TEST-5b1d-secret";
const CREDENTIALS = {
    loginUrl: "https://example.com/login",
    password: PASSWORD,
    successCheck: { kind: "url-prefix", value: "/konto" },
    username: "tester@example.com",
};

const check = vi.fn<Check>(async (_origin, input) => {
    return {
        ...(input.login === undefined || "skipped" in input.login ? {} : { login: { outcome: "wrong-credentials" as const } }),
        report: { ok: "report" },
        startLoaded: true,
    };
});
const loginTest = vi.fn(async (_origin: string, _credentials: LoginCredentials): Promise<LoginOutcome> => "ok");
const signed = createEngineServer(check, { loginTest, resolve: publicResolver, secrets: [SECRET] });
const open = createEngineServer(check, { loginTest, resolve: publicResolver, secrets: [] });

const base = (server: ReturnType<typeof createEngineServer>): string => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

const post = async (server: ReturnType<typeof createEngineServer>, path: string, value: unknown, sign = false): Promise<Response> => {
    const body = JSON.stringify(value);
    const timestamp = String(Date.now());

    return fetch(`${base(server)}${path}`, {
        body,
        headers: {
            "content-type": "application/json",
            ...(sign
                ? {
                      [LENGTH_HEADER]: String(Buffer.byteLength(body)),
                      [LENGTH_SIGNATURE_HEADER]: signLength(SECRET, timestamp, Buffer.byteLength(body)),
                      [SIGNATURE_HEADER]: signBody(SECRET, timestamp, Buffer.from(body)),
                      [TIMESTAMP_HEADER]: timestamp,
                  }
                : {}),
        },
        method: "POST",
    });
};

beforeAll(async () => {
    await Promise.all([signed, open].map(async (server) => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))));
});

afterAll(async () => {
    await Promise.all([signed, open].map(async (server) => new Promise((resolve) => server.close(resolve))));
});

describe("the login in a check request", () => {
    const body = { locale: "de", login: { credentials: CREDENTIALS, paths: ["/konto"] }, url: "https://example.com" };

    it("is passed to the check, and a fixed outcome comes back with the report", async () => {
        const response = await post(signed, "/check", body, true);
        const answer = (await response.json()) as { login?: unknown };

        expect(response.status).toBe(200);
        expect(answer.login).toStrictEqual({ outcome: "wrong-credentials" });
        expect(JSON.stringify(answer)).not.toContain(PASSWORD);
        expect(check).toHaveBeenLastCalledWith(
            "https://example.com",
            expect.objectContaining({ login: { credentials: expect.objectContaining({ password: PASSWORD }), paths: ["/konto"] } }),
        );
    });

    it("is refused by an engine without a secret, as the password would cross an open door", async () => {
        check.mockClear();

        const response = await post(open, "/check", body);

        expect(response.status).toBe(503);
        expect(await response.text()).not.toContain(PASSWORD);
        expect(check).not.toHaveBeenCalled();
    });

    it("lets a request that only says the login was skipped through an open engine", async () => {
        expect((await post(open, "/check", { locale: "de", login: { skipped: "paused" }, url: "https://example.com" })).status).toBe(200);
    });

    it("is refused unless it has the shape: details, at most ten paths, a known skip reason", () => {
        const input = (login: unknown) => parseInput({ locale: "de", login, url: "https://example.com" });

        expect(input({ credentials: CREDENTIALS, paths: ["/konto"] })).toMatchObject({
            login: { credentials: { username: "tester@example.com" }, paths: ["/konto"] },
        });
        expect(input({ credentials: CREDENTIALS, paths: Array.from({ length: 11 }, (_, index) => `/p${index}`) })).toBeUndefined();
        expect(input({ credentials: { ...CREDENTIALS, password: "" }, paths: [] })).toBeUndefined();
        expect(input({ credentials: { ...CREDENTIALS, successCheck: { kind: "other", value: "x" } }, paths: [] })).toBeUndefined();
        expect(input({ credentials: { ...CREDENTIALS, submitSelector: 5 }, paths: [] })).toBeUndefined();
        expect(input({ credentials: CREDENTIALS, paths: [5] })).toBeUndefined();
        expect(input({ skipped: "elsewhere" })).toBeUndefined();
        expect(input({ skipped: "unreadable" })).toStrictEqual({
            budget: undefined,
            context: areaContext(),
            locale: "de",
            login: { skipped: "unreadable" },
            pinned: [],
            rotation: [],
            url: "https://example.com",
        });
        expect(input("text")).toBeUndefined();
    });
});

describe("POST /login-test", () => {
    it("does not log in to a name that resolves to a private address", async () => {
        loginTest.mockClear();

        const inside = createEngineServer(check, { loginTest, resolve: async () => [{ address: "10.0.0.1" }], secrets: [SECRET] });

        await new Promise<void>((resolve) => void inside.listen(0, "127.0.0.1", resolve));

        try {
            expect((await post(inside, "/login-test", { credentials: CREDENTIALS, url: "https://points-inside.example.test" }, true)).status).toBe(400);
            expect(loginTest).not.toHaveBeenCalled();
        } finally {
            await new Promise((resolve) => void inside.close(resolve));
        }
    });

    it("logs in alone and answers a fixed code", async () => {
        const response = await post(signed, "/login-test", { credentials: CREDENTIALS, url: "https://example.com" }, true);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ outcome: "ok" });
        expect(loginTest).toHaveBeenLastCalledWith("https://example.com", expect.objectContaining({ username: "tester@example.com" }));
    });

    it("is refused without a secret, without a signature, for a private address and for a body that is not its shape", async () => {
        loginTest.mockClear();

        expect((await post(open, "/login-test", { credentials: CREDENTIALS, url: "https://example.com" })).status).toBe(503);
        expect((await post(signed, "/login-test", { credentials: CREDENTIALS, url: "https://example.com" })).status).toBe(401);
        expect((await post(signed, "/login-test", { credentials: CREDENTIALS, url: "http://127.0.0.1" }, true)).status).toBe(400);
        expect((await post(signed, "/login-test", { credentials: { ...CREDENTIALS, password: undefined }, url: "https://example.com" }, true)).status).toBe(
            400,
        );
        expect(loginTest).not.toHaveBeenCalled();
    });
});
