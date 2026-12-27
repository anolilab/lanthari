import { EventEmitter } from "node:events";

import { afterEach, describe, expect, it, vi } from "vitest";

import { acquirePinnedProxy, onPinRefused, setPinnedProxyProvider } from "@/lib/site-check/capture/pinning";
import { createEngineServer, installStopHandler, startPinning, stopOnSignal } from "@/server/engine-server";
import type { PinnedProxyPool, PinnedProxyPoolOptions } from "@/server/pinned-proxy";
import { publicResolver } from "@/server/engine-fixture";

/** A stop signal ends the engine with exit code 0 once the requests in flight are answered, so the platform does not report a normal stop as 143. */

describe("stopOnSignal", () => {
    it("exits 0 once the server has closed, and not before", async () => {
        const server = createEngineServer(async () => ({ report: {}, startLoaded: true }), { resolve: publicResolver, secrets: [] });
        const exit = vi.fn<(code: number) => void>();

        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });

        stopOnSignal(server, exit);

        expect(server.listening).toBe(false);
        await vi.waitFor(() => {
            expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        });
    });

    it("waits for a request in flight before it exits", async () => {
        let release: () => void = () => undefined;
        const held = new Promise<void>((done) => {
            release = done;
        });
        const server = createEngineServer(async () => ({ report: {}, startLoaded: true }), { resolve: publicResolver, secrets: [] });
        const exit = vi.fn<(code: number) => void>();

        server.removeAllListeners("request");
        const received = new Promise<void>((done) => {
            server.on("request", (_request, response) => {
                done();
                void held.then(() => response.end("done"));
            });
        });
        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });

        const address = server.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;
        const pending = fetch(`http://127.0.0.1:${String(port)}/`, { headers: { connection: "close" } }).then((response) => response.text());

        await received;
        stopOnSignal(server, exit);
        await new Promise((done) => setTimeout(done, 50));

        expect(exit).not.toHaveBeenCalled();

        release();

        expect(await pending).toBe("done");
        await vi.waitFor(() => {
            expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        });
    });
});

describe("installStopHandler", () => {
    it("stops the server and exits 0 when the platform's SIGTERM arrives, and only then", async () => {
        const server = createEngineServer(async () => ({ report: {}, startLoaded: true }), { resolve: publicResolver, secrets: [] });
        const exit = vi.fn<(code: number) => void>();
        const emitter = new EventEmitter();

        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });
        installStopHandler(emitter, server, exit);

        expect(server.listening).toBe(true);
        expect(exit).not.toHaveBeenCalled();

        emitter.emit("SIGTERM");

        expect(server.listening).toBe(false);
        await vi.waitFor(() => {
            expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        });
    });
});

describe("the pinning proxy at start and at stop", () => {
    it("stops only after the server has closed, which is after the requests in flight, and exits once it has stopped", async () => {
        const order: string[] = [];
        let release: () => void = () => undefined;
        const held = new Promise<void>((done) => {
            release = done;
        });
        const server = createEngineServer(async () => ({ report: {}, startLoaded: true }), { resolve: publicResolver, secrets: [] });
        const exit = vi.fn<(code: number) => void>(() => {
            order.push("exit");
        });

        server.removeAllListeners("request");
        const received = new Promise<void>((done) => {
            server.on("request", (_request, response) => {
                done();
                void held.then(() => {
                    order.push("answered");
                    response.end("done");
                });
            });
        });
        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });

        const address = server.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;
        const pending = fetch(`http://127.0.0.1:${String(port)}/`, { headers: { connection: "close" } }).then((response) => response.text());

        await received;
        stopOnSignal(server, exit, async () => {
            order.push("proxy stopped");
        });
        await new Promise((done) => setTimeout(done, 50));

        expect(order).toStrictEqual([]);

        release();
        await pending;
        await vi.waitFor(() => {
            expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        });
        expect(order).toStrictEqual(["answered", "proxy stopped", "exit"]);
    });

    it("still exits 0 when stopping the proxy fails", async () => {
        const server = createEngineServer(async () => ({ report: {}, startLoaded: true }), { resolve: publicResolver, secrets: [] });
        const exit = vi.fn<(code: number) => void>();
        const emitter = new EventEmitter();

        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });
        installStopHandler(emitter, server, exit, async () => {
            throw new Error("already gone");
        });
        emitter.emit("SIGTERM");

        await vi.waitFor(() => {
            expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        });
    });
});

describe("startPinning", () => {
    afterEach(() => {
        setPinnedProxyProvider(undefined);
        vi.useRealTimers();
    });

    /** A pool that hands out ports and keeps what it was asked. */
    const fakePool = (): {
        options: PinnedProxyPoolOptions | undefined;
        pool: PinnedProxyPool;
        released: number[];
        start: (options: PinnedProxyPoolOptions) => PinnedProxyPool;
    } => {
        const state: { options: PinnedProxyPoolOptions | undefined; released: number[] } = { options: undefined, released: [] };
        let next = 5481;
        const pool: PinnedProxyPool = {
            acquire: async () => {
                const port = next++;

                return {
                    port,
                    release: async () => {
                        state.released.push(port);
                    },
                };
            },
            ports: () => [],
            stats: () => {
                return {
                    dropped: 2,
                    lookups: { active: 1, cached: 0, queued: 0 },
                    peak: 0,
                    proxies: 0,
                    refused: { "address-not-public": 3, "invalid-host": 0, "name-not-public": 1, "port-zero": 0 },
                };
            },
            stop: vi.fn(async () => undefined),
        };

        return {
            get options() {
                return state.options;
            },
            pool,
            released: state.released,
            start: (options) => {
                state.options = options;

                return pool;
            },
        };
    };

    it("starts nothing when pinning is off, and says the peer check runs as configured", async () => {
        const lines: string[] = [];
        const fake = fakePool();
        const start = vi.fn(fake.start);

        await expect(startPinning({ ENGINE_PINNED_PROXY: "0" }, (line) => lines.push(line), { start })).resolves.toBeUndefined();
        expect(start).not.toHaveBeenCalled();
        expect(await acquirePinnedProxy()).toBeUndefined();
        expect(lines).toStrictEqual(["engine pinned proxy: off (the peer check runs as ENGINE_PEER_CHECK says)"]);
    });

    it("starts a pool, tries one proxy and gives it back, hands the pool to the browser source, and says the peer check is off by design", async () => {
        const lines: string[] = [];
        const fake = fakePool();
        const pinning = await startPinning({ ENGINE_PINNED_PROXY: "1" }, (line) => lines.push(line), { start: fake.start });

        expect(fake.released).toStrictEqual([5481]);
        expect(await acquirePinnedProxy()).toMatchObject({ port: 5482 });
        expect(lines).toStrictEqual(["engine pinned proxy: on (a proxy on 127.0.0.1 for each browser); the peer check is off by design while it is on"]);

        await (pinning !== undefined && "stop" in pinning ? pinning.stop() : undefined);

        expect(fake.pool.stop).toHaveBeenCalledTimes(1);
        expect(await acquirePinnedProxy()).toBeUndefined();
    });

    it("fails the start when a proxy cannot be had: no provider is set, and the caller exits non-zero", async () => {
        const lines: string[] = [];
        const fake = fakePool();

        fake.pool.acquire = async () => {
            throw new Error("EADDRINUSE");
        };

        const pinning = await startPinning({ ENGINE_PINNED_PROXY: "1" }, (line) => lines.push(line), { start: fake.start });

        expect(pinning).toStrictEqual({ failed: true });
        expect(await acquirePinnedProxy()).toBeUndefined();
        expect(fake.pool.stop).toHaveBeenCalledTimes(1);
        expect(lines).toStrictEqual(["engine pinned proxy: asked for (ENGINE_PINNED_PROXY=1) and it did not start; the engine does not start"]);
    });

    it("tells the browser steps of a refusal, and logs the host, the port and a fixed reason", async () => {
        const lines: string[] = [];
        const fake = fakePool();
        const heard: unknown[] = [];
        const unlisten = onPinRefused((refusal) => heard.push(refusal));

        await startPinning({ ENGINE_PINNED_PROXY: "1" }, (line) => lines.push(line), { start: fake.start });
        fake.options?.onRefused?.({ host: "rebind.test", port: 443, proxyPort: 5482, reason: "address-not-public" });
        unlisten();

        expect(heard).toStrictEqual([{ host: "rebind.test", port: 443, proxyPort: 5482 }]);
        expect(lines.at(-1)).toBe("engine pinned proxy refused rebind.test:443 (address-not-public)");
    });

    it("writes only printable ASCII of a host, cut short", async () => {
        const lines: string[] = [];
        const fake = fakePool();

        await startPinning({ ENGINE_PINNED_PROXY: "1" }, (line) => lines.push(line), { start: fake.start });
        fake.options?.onRefused?.({ host: `evil\u001b[2J\n${"x".repeat(300)}`, port: 80, proxyPort: 5482, reason: "invalid-host" });

        const line = lines.at(-1) ?? "";

        expect(line).not.toMatch(/[^\u0020-\u007E]/u);
        expect(line.startsWith("engine pinned proxy refused evil?[2J?xxx")).toBe(true);
        expect(line.length).toBeLessThan(190);
    });

    it("logs at most 100 refusals a window, then a summary of the counters, and starts a new window", async () => {
        vi.useFakeTimers();

        const lines: string[] = [];
        const fake = fakePool();

        await startPinning({ ENGINE_PINNED_PROXY: "1" }, (line) => lines.push(line), { start: fake.start, windowMs: 60_000 });

        for (let index = 0; index < 130; index += 1) {
            fake.options?.onRefused?.({ host: `h${String(index)}.test`, port: 80, proxyPort: 5482, reason: "address-not-public" });
        }

        expect(lines.filter((line) => line.startsWith("engine pinned proxy refused"))).toHaveLength(100);

        vi.advanceTimersByTime(60_000);

        expect(lines.at(-1)).toBe(
            "engine pinned proxy, last window: 130 refusals (30 not logged); all time: address-not-public 3, name-not-public 1, invalid-host 0, port-zero 0; clients dropped at a limit 2; lookups running or waiting 1",
        );

        fake.options?.onRefused?.({ host: "again.test", port: 80, proxyPort: 5482, reason: "address-not-public" });

        expect(lines.at(-1)).toBe("engine pinned proxy refused again.test:80 (address-not-public)");

        vi.advanceTimersByTime(60_000);
        vi.advanceTimersByTime(60_000);

        expect(lines.filter((line) => line.startsWith("engine pinned proxy, last window"))).toHaveLength(2);
    });
});
