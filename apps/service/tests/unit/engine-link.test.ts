import { afterEach, describe, expect, it, vi } from "vitest";

import { callEngineAccessibility, callEngineDeliver, callEngineLoginTest, callHttpEngine, isLoginLinkAllowed, signEngineLength, signEngineRequest } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import { ENGINE_CONTAINER_URL, engineInstanceOf, engineLinkOf, readEngineLink, warmEngine, warmEngineLink } from "../../lunora/lib/engine-link";
import { report as reportOf } from "../support/report";

const SECRET = "s".repeat(32);
const input = { budget: 60, locale: "de" as const, origin: "https://example.de", pinned: [], rotation: [] };
const answer = (): Response => Response.json({ ms: 10, report: reportOf(), startLoaded: true });

/** A stand-in for the container: what it was asked, and a fixed answer. */
const container = (respond: () => Response = answer) => {
    const asked: { init: RequestInit | undefined; path: string }[] = [];

    return { asked, fetch: async (path: Request | string, init?: RequestInit) => (asked.push({ init, path: String(path) }), respond()) };
};

/** What a request that reached the plain `fetch` was: nothing may reach it when the container carries the call. */
const plain = (): { calls: string[]; fetch: Fetch } => {
    const calls: string[] = [];

    return { calls, fetch: async (url) => (calls.push(url), answer()) };
};

/**
 * Lets the promise chains of `warmEngineLink` and `warmEngine` run to their end. They hold no timer, only reads of the environment and
 * promise callbacks, so a few turns of the event loop are enough: a test that expects nothing to happen cannot wait for an event.
 */
const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn += 1) {
        // eslint-disable-next-line no-await-in-loop -- one turn after the other
        await new Promise<void>((resolve) => {
            setImmediate(resolve);
        });
    }
};

describe(engineLinkOf, () => {
    it("keeps the action's fetch and ENGINE_URL in development, even when a container is bound", () => {
        const { fetch } = plain();
        const link = engineLinkOf({ container: container(), fetch, isDevelopment: true, url: "http://127.0.0.1:8090" });

        expect(link.fetch).toBe(fetch);
        expect(link.url).toBe("http://127.0.0.1:8090");
    });

    it("keeps the action's fetch and ENGINE_URL when no container is bound", () => {
        const { fetch } = plain();
        const link = engineLinkOf({ container: undefined, fetch, isDevelopment: false, url: "https://engine.example" });

        expect(link.fetch).toBe(fetch);
        expect(link.url).toBe("https://engine.example");
    });

    it("sends a call through the container with its path alone, and prefers it to ENGINE_URL", async () => {
        const engine = container();
        const { calls, fetch } = plain();
        const link = engineLinkOf({ container: engine, fetch, isDevelopment: false, url: "https://old-engine.example" });

        expect(link.url).toBe(ENGINE_CONTAINER_URL);

        await callHttpEngine(link.fetch, link.url, input, SECRET);

        expect(calls).toStrictEqual([]);
        expect(engine.asked.map(({ path }) => path)).toStrictEqual(["/check"]);
    });

    it("keeps a link that may carry a login: the address through the container is https, the one in development is loopback only", () => {
        const { fetch } = plain();
        const deployed = engineLinkOf({ container: container(), fetch, isDevelopment: false, url: undefined });
        const local = engineLinkOf({ container: undefined, fetch, isDevelopment: true, url: "http://127.0.0.1:8090" });

        expect(isLoginLinkAllowed(deployed.url, false)).toBe(true);
        expect(isLoginLinkAllowed(local.url, true)).toBe(true);
        expect(isLoginLinkAllowed(local.url, false)).toBe(false);
    });

    it("leaves an engine that is neither bound nor addressed unconfigured, in production and in development", async () => {
        const { calls, fetch } = plain();

        for (const isDevelopment of [false, true]) {
            const link = engineLinkOf({ container: undefined, fetch, isDevelopment, url: undefined });

            await expect(callHttpEngine(link.fetch, link.url, input, SECRET)).rejects.toMatchObject({ code: "engine_unconfigured" });
            await expect(callEngineLoginTest(link.fetch, link.url, { credentials: { loginUrl: "https://example.de/login", password: "pw", successCheck: { kind: "url-prefix", value: "/konto" }, username: "u" }, url: "https://example.de" }, SECRET)).resolves.toBe("unavailable");
            await expect(callEngineAccessibility(link.fetch, link.url, { origin: "https://example.de", pages: ["https://example.de/a"], tabs: 1 }, SECRET)).resolves.toBeUndefined();
            await expect(callEngineDeliver(link.fetch, link.url, { body: "{}", headers: {}, url: "https://hooks.example/x" }, SECRET)).resolves.toStrictEqual({ reason: "error", status: 0 });
        }

        expect(calls).toStrictEqual([]);
    });

    it("signs every request that goes through the container as it signs one that goes over the network", async () => {
        const engine = container();
        const { fetch } = plain();
        const link = engineLinkOf({ container: engine, fetch, isDevelopment: false, url: undefined });

        await callHttpEngine(link.fetch, link.url, input, SECRET);

        const sent = engine.asked[0];
        const headers = sent?.init?.headers as Record<string, string>;
        const body = String(sent?.init?.body);

        expect(headers["x-engine-signature"]).toBe(await signEngineRequest(SECRET, headers["x-engine-timestamp"] ?? "", body));
        expect(headers["x-engine-length-signature"]).toBe(await signEngineLength(SECRET, headers["x-engine-timestamp"] ?? "", new TextEncoder().encode(body).byteLength));
        expect(sent?.init?.method).toBe("POST");
        // A redirect from the engine is still never followed, and the timeout still applies.
        expect(sent?.init?.redirect).toBe("manual");
        expect(sent?.init?.signal).toBeInstanceOf(AbortSignal);
    });

    it("reaches the engine's other routes through the container too", async () => {
        const engine = container(() => Response.json({ attempted: [], pages: [], status: 200 }));
        const { fetch } = plain();
        const link = engineLinkOf({ container: engine, fetch, isDevelopment: false, url: undefined });

        await callEngineAccessibility(link.fetch, link.url, { origin: "https://example.de", pages: ["https://example.de/a"], tabs: 1 }, SECRET);
        await callEngineLoginTest(link.fetch, link.url, { credentials: { loginUrl: "https://example.de/login", password: "pw", successCheck: { kind: "url-prefix", value: "/konto" }, username: "u" }, url: "https://example.de" }, SECRET);
        await callEngineDeliver(link.fetch, link.url, { body: "{}", headers: {}, url: "https://hooks.example/x" }, SECRET);

        expect(engine.asked.map(({ path }) => path)).toStrictEqual(["/accessibility", "/login-test", "/deliver"]);
    });

    it("answers a container that cannot be reached as an engine that is unavailable", async () => {
        const link = engineLinkOf({
            container: {
                fetch: async () => {
                    throw new Error("no Container instance available");
                },
            },
            fetch: plain().fetch,
            isDevelopment: false,
            url: undefined,
        });

        await expect(callHttpEngine(link.fetch, link.url, input, SECRET)).rejects.toMatchObject({ code: "engine_unavailable" });
    });
});

/** A Durable Object namespace that records which one it was asked through: the pinned one, or the unpinned one it must not be. */
const namespace = () => {
    const seen = { jurisdictions: [] as string[], names: [] as string[], requests: [] as Request[], unpinned: 0 };
    const pinned = {
        get: () => ({
            fetch: async (request: Request) => {
                seen.requests.push(request);

                return answer();
            },
        }),
        idFromName: (name: string) => (seen.names.push(name), name),
    };

    return {
        seen,
        value: {
            get: () => (seen.unpinned += 1, pinned.get()),
            idFromName: (name: string) => (seen.unpinned += 1, name),
            jurisdiction: (jurisdiction: string) => (seen.jurisdictions.push(jurisdiction), pinned),
        },
    };
};

describe(engineInstanceOf, () => {
    it("maps the exact free kind to `free` and everything else, unknown values included, to `runs`", () => {
        expect(engineInstanceOf("free")).toBe("free");
        expect(engineInstanceOf("runs")).toBe("runs");

        for (const kind of [undefined, null, "", "Free", " free", "public", "verified", 0, {}]) {
            expect(engineInstanceOf(kind)).toBe("runs");
        }
    });
});

describe(readEngineLink, () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reads ENGINE_URL and ENGINE_SECRET and uses the action's fetch in development, whatever is bound", async () => {
        const engine = namespace();
        const { fetch } = plain();
        const link = await readEngineLink({ env: { CONTAINER_ENGINE_DURABLE: engine.value, ENGINE_SECRET: SECRET, ENGINE_URL: "http://127.0.0.1:8090" }, fetch }, "free");

        expect(link).toStrictEqual({ fetch, secret: SECRET, url: "http://127.0.0.1:8090" });
        expect(engine.seen).toStrictEqual({ jurisdictions: [], names: [], requests: [], unpinned: 0 });
    });

    it("is unconfigured in development without ENGINE_URL", async () => {
        const { fetch } = plain();
        const link = await readEngineLink({ env: {}, fetch }, "runs");

        await expect(callHttpEngine(link.fetch, link.url, input, link.secret)).rejects.toMatchObject({ code: "engine_unconfigured" });
    });

    it("calls the runs instance in the EU jurisdiction when deployed, over an https address, signed", async () => {
        vi.stubEnv("DEV", false);

        const engine = namespace();
        const { calls, fetch } = plain();
        const link = await readEngineLink({ env: { CONTAINER_ENGINE_DURABLE: engine.value, ENGINE_SECRET: SECRET }, fetch }, "runs");

        expect(link.url).toBe(ENGINE_CONTAINER_URL);
        expect(link.secret).toBe(SECRET);

        await callHttpEngine(link.fetch, link.url, input, link.secret);

        const [request] = engine.seen.requests;

        expect(calls).toStrictEqual([]);
        expect(engine.seen.jurisdictions).toStrictEqual(["eu"]);
        expect(engine.seen.names).toStrictEqual(["runs"]);
        expect(engine.seen.unpinned).toBe(0);
        expect(new URL(request?.url ?? "").pathname).toBe("/check");
        expect(request?.headers.get("x-engine-signature")).toMatch(/^v1=/u);
    });

    it("sends the free check to the `free` instance and every other kind to `runs`, both in the EU jurisdiction", async () => {
        vi.stubEnv("DEV", false);

        const { fetch } = plain();
        const names: Record<string, string[]> = {};

        for (const kind of ["free", "runs"] as const) {
            const engine = namespace();
            const link = await readEngineLink({ env: { CONTAINER_ENGINE_DURABLE: engine.value, ENGINE_SECRET: SECRET }, fetch }, kind);

            await callHttpEngine(link.fetch, link.url, input, link.secret);

            expect(engine.seen.jurisdictions).toStrictEqual(["eu"]);
            expect(engine.seen.unpinned).toBe(0);
            names[kind] = engine.seen.names;
        }

        expect(names).toStrictEqual({ free: ["free"], runs: ["runs"] });
    });

    it("sends a kind it does not know to `runs`, never to `free`", async () => {
        vi.stubEnv("DEV", false);

        const { fetch } = plain();

        for (const kind of [undefined, "", "FREE", "free ", "verified", "public", null, 1]) {
            const engine = namespace();
            const link = await readEngineLink({ env: { CONTAINER_ENGINE_DURABLE: engine.value, ENGINE_SECRET: SECRET }, fetch }, kind as never);

            await callHttpEngine(link.fetch, link.url, input, link.secret);

            expect(engine.seen.names).toStrictEqual(["runs"]);
        }
    });

    it("does not use the container while ENGINE_SECRET is missing: the engine is unconfigured, and nothing asks a container that cannot start", async () => {
        vi.stubEnv("DEV", false);

        const engine = namespace();
        const { fetch } = plain();
        const link = await readEngineLink({ env: { CONTAINER_ENGINE_DURABLE: engine.value }, fetch }, "runs");

        expect(link.secret).toBeUndefined();
        expect(link.fetch).toBe(fetch);
        await expect(callHttpEngine(link.fetch, link.url, input, link.secret)).rejects.toMatchObject({ code: "engine_unconfigured" });
        expect(engine.seen).toStrictEqual({ jurisdictions: [], names: [], requests: [], unpinned: 0 });
    });

    it("is unconfigured when deployed with neither the binding nor ENGINE_URL, and uses ENGINE_URL when only that is set", async () => {
        vi.stubEnv("DEV", false);

        const { fetch } = plain();
        const bare = await readEngineLink({ env: { ENGINE_SECRET: SECRET }, fetch }, "runs");
        const addressed = await readEngineLink({ env: { ENGINE_SECRET: SECRET, ENGINE_URL: "https://engine.example" }, fetch }, "free");

        await expect(callHttpEngine(bare.fetch, bare.url, input, bare.secret)).rejects.toMatchObject({ code: "engine_unconfigured" });
        expect(addressed).toStrictEqual({ fetch, secret: SECRET, url: "https://engine.example" });
    });
});

describe(warmEngineLink, () => {
    it("asks the container for /health, unsigned, through the container's own fetch", async () => {
        const engine = container(() => new Response("ok"));
        const { calls, fetch } = plain();

        warmEngineLink({ ...engineLinkOf({ container: engine, fetch, isDevelopment: false, url: undefined }), secret: SECRET });
        await vi.waitFor(() => expect(engine.asked).toHaveLength(1));

        expect(engine.asked[0]?.path).toBe("/health");
        expect(engine.asked[0]?.init?.method).toBe("GET");
        expect(new Headers(engine.asked[0]?.init?.headers).has("x-engine-signature")).toBe(false);
        expect(calls).toStrictEqual([]);
    });

    it("returns at once, before the container has answered", () => {
        const { fetch } = plain();
        const never = { fetch: () => new Promise<Response>(() => undefined) };
        const link = engineLinkOf({ container: never, fetch, isDevelopment: false, url: undefined });

        expect(warmEngineLink({ ...link, secret: SECRET })).toBeUndefined();
    });

    it("drops a failure: a container that cannot start rejects nothing the caller sees", async () => {
        const unhandled = vi.fn();
        const { fetch } = plain();
        const link = engineLinkOf({
            container: {
                fetch: async () => {
                    throw new Error("no Container instance available");
                },
            },
            fetch,
            isDevelopment: false,
            url: undefined,
        });

        process.on("unhandledRejection", unhandled);
        warmEngineLink({ ...link, secret: SECRET });
        await settled();
        process.off("unhandledRejection", unhandled);

        expect(unhandled).not.toHaveBeenCalled();
    });

    it("does nothing without ENGINE_SECRET, in development, or for an engine somebody hosts", async () => {
        const engine = container();
        const { calls, fetch } = plain();

        warmEngineLink({ ...engineLinkOf({ container: engine, fetch, isDevelopment: false, url: undefined }), secret: undefined });
        warmEngineLink({ ...engineLinkOf({ container: engine, fetch, isDevelopment: true, url: "http://127.0.0.1:8090" }), secret: SECRET });
        warmEngineLink({ ...engineLinkOf({ container: undefined, fetch, isDevelopment: false, url: "https://engine.example" }), secret: SECRET });
        await settled();

        expect(engine.asked).toStrictEqual([]);
        expect(calls).toStrictEqual([]);
    });
});

describe(warmEngine, () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reads the link and wakes the instance of its kind in the EU jurisdiction when deployed with the secret: a run's warm-up touches `runs` only, a free check's `free` only", async () => {
        vi.stubEnv("DEV", false);

        const names: Record<string, string[]> = {};

        for (const kind of ["runs", "free"] as const) {
            const engine = namespace();

            warmEngine({ env: { CONTAINER_ENGINE_DURABLE: engine.value, ENGINE_SECRET: SECRET } }, kind);
            await vi.waitFor(() => expect(engine.seen.requests).toHaveLength(1));

            expect(new URL(engine.seen.requests[0]?.url ?? "").pathname).toBe("/health");
            expect(engine.seen.jurisdictions).toStrictEqual(["eu"]);
            expect(engine.seen.unpinned).toBe(0);
            names[kind] = engine.seen.names;
        }

        expect(names).toStrictEqual({ free: ["free"], runs: ["runs"] });
    });

    it("does not touch the container without ENGINE_SECRET or in development", async () => {
        const engine = namespace();

        warmEngine({ env: { CONTAINER_ENGINE_DURABLE: engine.value, ENGINE_SECRET: SECRET } }, "runs");
        vi.stubEnv("DEV", false);
        warmEngine({ env: { CONTAINER_ENGINE_DURABLE: engine.value } }, "free");
        await settled();

        expect(engine.seen).toStrictEqual({ jurisdictions: [], names: [], requests: [], unpinned: 0 });
    });
});
