import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { LimitEnv } from "../../lunora/lib/address-limit";
import { limitByAddress, LIMITS } from "../../lunora/lib/address-limit";

/** The per-address limit in front of /mcp, its card and /api/v1: counts, answers 429, and refuses (503) a deployed worker without its binding. */

const BASE = { BETTER_AUTH_URL: "https://app.example" };
const get = (path: string, ip = "203.0.113.7"): Request => new Request(`https://app.example${path}`, { headers: { "cf-connecting-ip": ip } });
const binding = (success: boolean) => ({ limit: vi.fn(async () => ({ success })) });

afterEach(() => {
    vi.restoreAllMocks();
});

describe("with the binding", () => {
    it("lets a request through that is under the limit, and counts each route apart per address", async () => {
        const limiter = binding(true);
        const env: LimitEnv = { ...BASE, MCP_RATE_LIMITER: limiter };

        await expect(limitByAddress(get("/mcp"), env)).resolves.toBeUndefined();
        await expect(limitByAddress(get("/mcp/server-card"), env)).resolves.toBeUndefined();
        await expect(limitByAddress(get("/api/v1/sites"), env)).resolves.toBeUndefined();
        await expect(limitByAddress(get("/api/v1"), env)).resolves.toBeUndefined();
        expect(limiter.limit.mock.calls.map(([input]) => (input as { key: string }).key)).toStrictEqual([
            "203.0.113.7",
            "card:203.0.113.7",
            "api:203.0.113.7",
            "api:203.0.113.7",
        ]);
    });

    it("answers 429 with retry-after in each route's own shape", async () => {
        const env: LimitEnv = { ...BASE, MCP_RATE_LIMITER: binding(false) };
        const mcp = (await limitByAddress(get("/mcp"), env))!;
        const api = (await limitByAddress(get("/api/v1/runs/x"), env))!;

        expect([mcp.status, api.status]).toStrictEqual([429, 429]);
        expect(mcp.headers.get("retry-after")).toBe("60");
        expect(await mcp.json()).toStrictEqual({ error: "rate_limited" });
        expect(await api.json()).toMatchObject({ error: { code: "rate_limited" } });
    });

    it("ignores every other path and does not ask the limiter", async () => {
        const limiter = binding(false);

        await expect(limitByAddress(get("/dashboard"), { ...BASE, MCP_RATE_LIMITER: limiter })).resolves.toBeUndefined();
        await expect(limitByAddress(get("/api/auth/sign-in"), { ...BASE, MCP_RATE_LIMITER: limiter })).resolves.toBeUndefined();
        expect(limiter.limit).not.toHaveBeenCalled();
    });
});

describe("what a hosted assistant sends for all its users from one address", () => {
    const post = (path: string, headers: Record<string, string> = {}): Request => new Request(`https://app.example${path}`, { headers: { "cf-connecting-ip": "203.0.113.7", ...headers }, method: "POST" });
    const bearer = { authorization: "Bearer made-up" }; // secret-scanner:allow -- a made-up bearer value for the test, no credential.
    const bound = () => ({ MCP_HOSTED_RATE_LIMITER: binding(true), MCP_RATE_LIMITER: binding(true), MCP_REGISTER_RATE_LIMITER: binding(true) });

    it.each([
        ["/mcp with an access token", "/mcp", bearer, "MCP_HOSTED_RATE_LIMITER", "hosted:203.0.113.7"],
        ["/mcp without a credential", "/mcp", {}, "MCP_RATE_LIMITER", "203.0.113.7"],
        ["/mcp with a personal token", "/mcp", { ...bearer, "x-api-key": "made-up" }, "MCP_RATE_LIMITER", "203.0.113.7"],
        ["the token exchange", "/api/auth/oauth2/token", {}, "MCP_HOSTED_RATE_LIMITER", "token:203.0.113.7"],
        ["the token exchange with a trailing slash", "/api/auth/oauth2/token/", {}, "MCP_HOSTED_RATE_LIMITER", "token:203.0.113.7"],
        ["a registration", "/api/auth/oauth2/register", {}, "MCP_REGISTER_RATE_LIMITER", "register:203.0.113.7"],
    ] as const)("counts %s by its own limit", async (_name, path, headers, name, key) => {
        const env = bound();

        await expect(limitByAddress(post(path, headers), { ...BASE, ...env })).resolves.toBeUndefined();

        for (const [other, limiter] of Object.entries(env)) {
            expect(limiter.limit.mock.calls, other).toStrictEqual(other === name ? [[{ key }]] : []);
        }
    });

    it("answers 429 with retry-after once the limit is reached", async () => {
        const response = await limitByAddress(post("/api/auth/oauth2/register"), { ...BASE, MCP_REGISTER_RATE_LIMITER: binding(false) });

        expect(response?.status).toBe(429);
        expect(response?.headers.get("retry-after")).toBe("60");
    });

    it("refuses with 503 in a deployed worker without the binding, as nothing else counts these routes", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        expect((await limitByAddress(post("/api/auth/oauth2/register"), { ...BASE, MCP_RATE_LIMITER: binding(true) }))?.status).toBe(503);
        expect((await limitByAddress(post("/api/auth/oauth2/token"), { ...BASE, MCP_RATE_LIMITER: binding(true) }))?.status).toBe(503);
    });

    it("uses exactly the bindings wrangler.jsonc declares", () => {
        const declared = [...readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8").matchAll(/"name": "(MCP_\w*RATE_LIMITER)"/gu)].map((match) => match[1]);

        expect(new Set(declared)).toStrictEqual(new Set(Object.values(LIMITS)));
    });
});

describe("without the binding", () => {
    it("refuses with 503 and one log line in a deployed worker, on all three routes", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        for (const path of ["/mcp", "/mcp/server-card", "/api/v1/sites"]) {
            const response = (await limitByAddress(get(path), { ...BASE }))!;

            expect(response.status).toBe(503);
            expect(response.headers.get("cache-control")).toBe("no-store");
        }
    });

    it("also refuses when WORKER_ENV is anything but development", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        expect((await limitByAddress(get("/mcp"), { ...BASE, WORKER_ENV: "production" }))?.status).toBe(503);
        expect((await limitByAddress(get("/mcp"), { ...BASE, WORKER_ENV: "" }))?.status).toBe(503);
    });

    it("stays open in development", async () => {
        await expect(limitByAddress(get("/mcp"), { ...BASE, WORKER_ENV: "development" })).resolves.toBeUndefined();
        await expect(limitByAddress(get("/api/v1/sites"), { ...BASE, WORKER_ENV: "development" })).resolves.toBeUndefined();
    });

    it("never answers 503 for /mcp or its card while the MCP server is off: they stay 404 below", async () => {
        await expect(limitByAddress(get("/mcp"), { ...BASE, MCP_ENABLED: "0" })).resolves.toBeUndefined();
        await expect(limitByAddress(get("/mcp/server-card"), { ...BASE, MCP_ENABLED: "0" })).resolves.toBeUndefined();
        await expect(limitByAddress(get("/mcp"), {})).resolves.toBeUndefined();
    });

    it("logs once per isolate however many requests are refused", async () => {
        vi.resetModules();

        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const fresh = await import("../../lunora/lib/address-limit");

        for (let index = 0; index < 4; index += 1) {
            await fresh.limitByAddress(get("/mcp"), { ...BASE });
        }

        expect(error).toHaveBeenCalledTimes(1);
        expect(String(error.mock.calls[0]?.[0])).toContain("MCP_RATE_LIMITER");
    });
});
