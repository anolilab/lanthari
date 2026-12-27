import type { Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Check } from "@/server/engine-server";
import { bodyLimitOf, createEngineServer, MAX_BATCH_BODY_BYTES, MAX_CHECK_BODY_BYTES, MAX_SMALL_BODY_BYTES } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * The routes of the engine, and what each is refused for before its body is read: not a route or not a POST (404), a route that is never open
 * and has no secret (503), a body that is not JSON (415), in that order. Each route has its own body cap.
 */

const SECRET = "a-secret-of-more-than-thirty-two-characters-for-the-routes";
const check = vi.fn<Check>(async () => ({ report: { ok: "report" }, startLoaded: true }));
const open: Server = createEngineServer(check, { resolve: publicResolver, secrets: [] });
const signed: Server = createEngineServer(check, { resolve: publicResolver, secrets: [SECRET] });

const base = (server: Server): string => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("the engine server is not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

const answer = async (server: Server, path: string, init: { contentType?: string; method?: string } = {}): Promise<{ error: unknown; status: number }> => {
    const response = await fetch(`${base(server)}${path}`, {
        ...(init.method === "GET" ? {} : { body: "{}" }),
        headers: { "content-type": init.contentType ?? "application/json" },
        method: init.method ?? "POST",
    });
    const body = (await response.json().catch(() => ({}))) as { error?: unknown };

    return { error: body.error, status: response.status };
};

beforeAll(async () => {
    await Promise.all([open, signed].map(async (server) => new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve))));
});

afterAll(async () => {
    await Promise.all([open, signed].map(async (server) => new Promise<void>((resolve) => void server.close(() => resolve()))));
});

describe("the routes of the engine", () => {
    it.each(["/", "/probe", "/check/", "/Check", "/constructor", "/__proto__", "/toString"])(
        "answers 404 to a POST to %s, whatever the body type is",
        async (path) => {
            await expect(answer(open, path)).resolves.toStrictEqual({ error: "not_found", status: 404 });
            await expect(answer(signed, path, { contentType: "text/plain" })).resolves.toStrictEqual({ error: "not_found", status: 404 });
        },
    );

    it.each(["/check", "/accessibility", "/deliver", "/login-test"])("answers 404 to a GET to %s", async (path) => {
        await expect(answer(open, path, { method: "GET" })).resolves.toStrictEqual({ error: "not_found", status: 404 });
    });

    it("answers a GET to /health, and a POST to it is no route", async () => {
        await expect(answer(open, "/health", { method: "GET" })).resolves.toStrictEqual({ error: undefined, status: 200 });
        await expect(answer(open, "/health")).resolves.toStrictEqual({ error: "not_found", status: 404 });
    });

    it.each(["/deliver", "/login-test"])("never answers %s without a secret: 503 before the body type is looked at", async (path) => {
        await expect(answer(open, path)).resolves.toStrictEqual({ error: "engine_secret_required", status: 503 });
        await expect(answer(open, path, { contentType: "text/plain" })).resolves.toStrictEqual({ error: "engine_secret_required", status: 503 });
    });

    it.each(["/check", "/accessibility", "/deliver", "/login-test"])("answers 415 to a body that is not JSON on %s", async (path) => {
        await expect(answer(signed, path, { contentType: "text/plain" })).resolves.toStrictEqual({ error: "unsupported_media_type", status: 415 });
    });

    it.each(["/check", "/accessibility"])("lets %s without a secret go on to its body", async (path) => {
        await expect(answer(open, path, { contentType: "text/plain" })).resolves.toStrictEqual({ error: "unsupported_media_type", status: 415 });
        await expect(answer(open, path)).resolves.toMatchObject({ error: "bad_request", status: 400 });
    });
});

describe(bodyLimitOf, () => {
    it("is each route's own cap, and the small one for anything else", () => {
        expect(bodyLimitOf("/check")).toBe(MAX_CHECK_BODY_BYTES);
        expect(bodyLimitOf("/accessibility")).toBe(MAX_BATCH_BODY_BYTES);
        expect(bodyLimitOf("/deliver")).toBe(MAX_SMALL_BODY_BYTES);
        expect(bodyLimitOf("/login-test")).toBe(MAX_SMALL_BODY_BYTES);

        for (const url of [undefined, "", "/", "/probe", "/health", "/constructor", "/__proto__", "/check/"]) {
            expect(bodyLimitOf(url)).toBe(MAX_SMALL_BODY_BYTES);
        }
    });
});

describe("the log line of a check and of a batch", () => {
    const diagnostics = {
        counts: {},
        memory: { maxRssBytes: 1, startRssBytes: 1 },
        reasons: { "not-tested": { deadline: 1 } },
        timeline: [{ endMs: 5, phase: "browser-launch", startMs: 0 }],
        totalMs: 5,
    };

    const serve = async (lines: string[], logCheck: Check): Promise<{ close: () => Promise<void>; server: Server }> => {
        const server = createEngineServer(logCheck, {
            accessibility: async () => ({ attempted: ["https://example.de/a"], ok: true, scan: { pages: [] } }) as never,
            log: (line) => lines.push(line),
            resolve: publicResolver,
            secrets: [],
        });

        await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));

        return { close: async () => new Promise<void>((resolve) => void server.close(() => resolve())), server };
    };

    it("writes one line for a check, with the host only, and none for a request that is refused", async () => {
        const lines: string[] = [];
        const { close, server } = await serve(lines, async () => ({
            diagnostics: diagnostics as never,
            inventory: {} as never,
            links: {} as never,
            pageFacts: {} as never,
            report: {},
            startLoaded: true,
        }));

        await fetch(`${base(server)}/check`, {
            body: JSON.stringify({ budget: 5, locale: "de", pinned: [], rotation: [], url: "https://example.de/secret/path?token=1" }),
            headers: { "content-type": "application/json" },
            method: "POST",
        });
        await fetch(`${base(server)}/check`, { body: "{}", headers: { "content-type": "application/json" }, method: "POST" });

        expect(lines).toHaveLength(1);
        expect(JSON.parse(lines[0] ?? "")).toMatchObject({
            event: "engine.check",
            host: "example.de",
            launches: 1,
            reasons: { "not-tested": { deadline: 1 } },
        });
        expect(lines[0]).not.toContain("secret");
        expect(lines[0]).not.toContain("token");
        await close();
    });

    it("writes a line for a check that throws and for a batch the browser could not scan, with how they ended", async () => {
        const lines: string[] = [];
        const throwing = createEngineServer(
            async () => {
                throw new TypeError("a page said: do not log me");
            },
            { accessibility: async () => ({ error: "browser_unavailable", ok: false }), log: (line) => lines.push(line), resolve: publicResolver, secrets: [] },
        );

        await new Promise<void>((resolve) => void throwing.listen(0, "127.0.0.1", resolve));

        const checkAnswer = await fetch(`${base(throwing)}/check`, {
            body: JSON.stringify({ budget: 5, locale: "de", pinned: [], rotation: [], url: "https://example.de/x" }),
            headers: { "content-type": "application/json" },
            method: "POST",
        });
        const batchAnswer = await fetch(`${base(throwing)}/accessibility`, {
            body: JSON.stringify({ origin: "https://example.de", pages: ["https://example.de/a"] }),
            headers: { "content-type": "application/json" },
            method: "POST",
        });

        expect(checkAnswer.status).toBe(500);
        expect(await batchAnswer.json()).toStrictEqual({ error: "browser_unavailable" });
        expect(lines.map((line) => JSON.parse(line))).toMatchObject([
            { event: "engine.check", host: "example.de", outcome: "error:TypeError" },
            { event: "engine.accessibility", host: "example.de", outcome: "browser_unavailable" },
        ]);
        expect(lines.join("")).not.toContain("do not log me");
        await new Promise<void>((resolve) => void throwing.close(() => resolve()));
    });

    it("writes one line for an accessibility batch", async () => {
        const lines: string[] = [];
        const { close, server } = await serve(lines, check);

        await fetch(`${base(server)}/accessibility`, {
            body: JSON.stringify({ origin: "https://example.de", pages: ["https://example.de/a"] }),
            headers: { "content-type": "application/json" },
            method: "POST",
        });

        expect(lines).toHaveLength(1);
        expect(JSON.parse(lines[0] ?? "")).toMatchObject({ event: "engine.accessibility", host: "example.de" });
        await close();
    });
});
