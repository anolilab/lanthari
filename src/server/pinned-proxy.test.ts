import type { Server } from "node:net";
import { connect, createServer, Socket } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Dial, PinnedProxy, PinnedProxyOptions, ProxyRefusal } from "@/server/pinned-proxy";
import { createPinnedLookup, createPinnedProxyPool, startPinnedProxy } from "@/server/pinned-proxy";

/**
 * The pinning proxy, spoken to by a small SOCKS5 client over a real socket. A name's answer is a stub resolver's, and the proxy's dial goes to a seam that records what it was
 * asked to connect to and reaches a local echo server: nothing here leaves this machine, and nothing is dialled for an address that was not judged public.
 */

const REPLY_OK = 0;
const REPLY_FAILURE = 1;
const REPLY_NOT_ALLOWED = 2;
const REPLY_HOST_UNREACHABLE = 4;
const REPLY_TTL_EXPIRED = 6;
const REPLY_COMMAND = 7;
const REPLY_ADDRESS_TYPE = 8;

const PUBLIC = "93.184.216.34";

const greeting = Buffer.from([5, 1, 0]);
const requestFor = (host: string, port: number, command = 1): Buffer => {
    const name = Buffer.from(host, "latin1");

    return Buffer.concat([Buffer.from([5, command, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]);
};
const requestForV4 = (octets: number[], port: number): Buffer => Buffer.from([5, 1, 0, 1, ...octets, port >> 8, port & 255]);
const requestForV6 = (groups: number[], port: number): Buffer =>
    Buffer.concat([Buffer.from([5, 1, 0, 4]), ...groups.map((group) => Buffer.from([group >> 8, group & 255])), Buffer.from([port >> 8, port & 255])]);

/** Reads exactly `length` bytes, or what came before the socket closed. */
const readBytes = async (socket: Socket, length: number): Promise<Buffer> =>
    new Promise((resolve) => {
        let received: Buffer = Buffer.alloc(0);
        const finish = (): void => {
            socket.removeListener("data", onData);
            socket.removeListener("close", finish);
            resolve(received);
        };
        const onData = (chunk: Buffer): void => {
            received = Buffer.concat([received, chunk]);

            if (received.length >= length) {
                finish();
            }
        };

        socket.on("data", onData);
        socket.once("close", finish);
    });

interface Exchange {
    /** The reply code, or undefined when the proxy closed without one. */
    code: number | undefined;
    socket: Socket;
}

describe("the pinning proxy", () => {
    let proxy: PinnedProxy | undefined;
    let echo: Server;
    let echoPort: number;
    let dials: string[];
    let refusals: ProxyRefusal[];
    const clients: Socket[] = [];
    const lookups: string[] = [];

    /** A resolver that answers from a table, and says which names were asked. */
    const resolverOf =
        (table: Record<string, string[] | (() => string[])>) =>
        async (hostname: string): Promise<{ address: string; family: number }[]> => {
            lookups.push(hostname);

            const answer = table[hostname];

            if (answer === undefined) {
                throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
            }

            return (typeof answer === "function" ? answer() : answer).map((address) => {
                return { address, family: address.includes(":") ? 6 : 4 };
            });
        };

    const echoDial: Dial = (address, port) => {
        dials.push(`${address}:${String(port)}`);

        return connect({ host: "127.0.0.1", port: echoPort });
    };

    const start = async (options: PinnedProxyOptions = {}): Promise<PinnedProxy> => {
        // The lookup keeps no answer unless a test asks for it, so each connection is judged by its own lookup.
        const lookup =
            options.lookup ?? (options.resolve === undefined ? undefined : createPinnedLookup({ negativeMs: 0, positiveMs: 0, resolve: options.resolve }));

        proxy = await startPinnedProxy({ dial: echoDial, onRefused: (refusal) => refusals.push(refusal), ...options, ...(lookup !== undefined && { lookup }) });

        return proxy;
    };

    const open = async (port: number): Promise<Socket> => {
        const socket = connect({ host: "127.0.0.1", port });

        clients.push(socket);
        socket.on("error", () => undefined);
        await new Promise<void>((resolve) => {
            socket.once("connect", resolve);
        });

        return socket;
    };

    /** The greeting and the request, and the answer to the request. */
    const exchange = async (request: Buffer, options: PinnedProxyOptions = {}): Promise<Exchange> => {
        const socket = await open((proxy ?? (await start(options))).port);

        socket.write(greeting);
        expect([...(await readBytes(socket, 2))]).toStrictEqual([5, 0]);
        socket.write(request);

        const answer = await readBytes(socket, 10);

        return { code: answer.length === 10 ? answer[1] : undefined, socket };
    };

    beforeEach(async () => {
        dials = [];
        refusals = [];
        lookups.length = 0;
        echo = createServer((socket) => {
            socket.on("error", () => undefined);
            socket.pipe(socket);
        });
        await new Promise<void>((resolve) => {
            echo.listen(0, "127.0.0.1", resolve);
        });

        const address = echo.address();

        echoPort = typeof address === "object" && address !== null ? address.port : 0;
    });

    afterEach(async () => {
        for (const socket of clients.splice(0)) {
            socket.destroy();
        }

        await proxy?.stop();
        proxy = undefined;
        await new Promise<void>((resolve) => {
            echo.close(() => {
                resolve();
            });
        });
    });

    describe("what it connects to", () => {
        it("tunnels to the address a name's lookup gave, both ways, and dials that address and no other", async () => {
            const { code, socket } = await exchange(requestFor("site.test", 443), { resolve: resolverOf({ "site.test": [PUBLIC] }) });

            expect(code).toBe(REPLY_OK);
            expect(dials).toStrictEqual([`${PUBLIC}:443`]);
            socket.write("ping");
            expect((await readBytes(socket, 4)).toString()).toBe("ping");
            expect(refusals).toStrictEqual([]);
        });

        it("carries a large body both ways without losing a byte (the slower side sets the pace)", async () => {
            const { socket } = await exchange(requestFor("site.test", 80), { resolve: resolverOf({ "site.test": [PUBLIC] }) });
            const body = Buffer.alloc(3 * 1024 * 1024, "x");
            const received = readBytes(socket, body.length);

            socket.write(body);
            expect((await received).length).toBe(body.length);
        });

        it("resolves again for every connection, so a name that answers publicly and then privately is refused the second time", async () => {
            let calls = 0;
            const resolve = resolverOf({ "rebind.test": () => (++calls === 1 ? [PUBLIC] : ["127.0.0.1"]) });
            const first = await exchange(requestFor("rebind.test", 80), { resolve });
            const second = await exchange(requestFor("rebind.test", 80));

            expect(first.code).toBe(REPLY_OK);
            expect(second.code).toBe(REPLY_NOT_ALLOWED);
            expect(dials).toStrictEqual([`${PUBLIC}:80`]);
            expect(refusals).toStrictEqual([{ host: "rebind.test", port: 80, reason: "address-not-public" }]);
        });

        it("refuses a name with a mixed answer whole, and dials nothing", async () => {
            const { code } = await exchange(requestFor("mixed.test", 80), { resolve: resolverOf({ "mixed.test": [PUBLIC, "10.0.0.5"] }) });

            expect(code).toBe(REPLY_NOT_ALLOWED);
            expect(dials).toStrictEqual([]);
        });

        it.each([
            ["private", "10.1.2.3"],
            ["loopback", "127.0.0.1"],
            ["link-local, the metadata address", "169.254.169.254"],
            ["shared address space", "100.64.0.1"],
            ["IPv6 loopback", "::1"],
            ["IPv6 unique-local", "fd00::1"],
            ["IPv6 link-local", "fe80::1"],
            ["IPv4-mapped loopback", "::ffff:127.0.0.1"],
            ["IPv4-mapped private, in hex", "::ffff:a00:1"],
            ["NAT64 of a private address", "64:ff9b::a00:1"],
            ["IPv6 documentation range", "2001:db8::1"],
            ["6to4", "2002:a00:1::1"],
            ["documentation IPv4", "203.0.113.9"],
            ["multicast", "224.0.0.1"],
        ])("refuses a name that resolves to a %s address", async (_label, address) => {
            const { code } = await exchange(requestFor("name.test", 80), { resolve: resolverOf({ "name.test": [address] }) });

            expect(code).toBe(REPLY_NOT_ALLOWED);
            expect(dials).toStrictEqual([]);
            expect(refusals).toStrictEqual([{ host: "name.test", port: 80, reason: "address-not-public" }]);
        });

        it("refuses a name with no address in DNS as a refused address, not as a site that is down", async () => {
            const { code } = await exchange(requestFor("empty.test", 80), { resolve: resolverOf({ "empty.test": [] }) });

            expect(code).toBe(REPLY_NOT_ALLOWED);
            expect(dials).toStrictEqual([]);
        });

        it("answers host unreachable, and reports no refusal, when the lookup fails", async () => {
            const { code } = await exchange(requestFor("gone.test", 80), { resolve: resolverOf({}) });

            expect(code).toBe(REPLY_HOST_UNREACHABLE);
            expect(refusals).toStrictEqual([]);
            expect(dials).toStrictEqual([]);
        });

        it("tries the next judged address when one does not connect", async () => {
            const attempts: string[] = [];
            const dial: Dial = (address) => {
                attempts.push(address);

                return address === PUBLIC ? connect({ host: "127.0.0.1", port: 1 }) : connect({ host: "127.0.0.1", port: echoPort });
            };
            const { code } = await exchange(requestFor("two.test", 80), { dial, resolve: resolverOf({ "two.test": [PUBLIC, "2606:4700::1"] }) });

            expect(code).toBe(REPLY_OK);
            expect(attempts).toStrictEqual([PUBLIC, "2606:4700::1"]);
        });
    });

    describe("a literal address, which a browser sends as a name too", () => {
        it.each([
            ["IPv4 as a name", requestFor("127.0.0.1", 80), "127.0.0.1"],
            ["private IPv4 as a name", requestFor("10.0.0.1", 80), "10.0.0.1"],
            ["metadata address as a name", requestFor("169.254.169.254", 80), "169.254.169.254"],
            ["IPv6 loopback as a name", requestFor("::1", 80), "::1"],
            ["IPv4-mapped loopback as a name", requestFor("::ffff:7f00:1", 80), "::ffff:7f00:1"],
            ["NAT64 as a name", requestFor("64:ff9b::a00:1", 80), "64:ff9b::a00:1"],
            ["IPv4 address type", requestForV4([192, 168, 1, 1], 80), "192.168.1.1"],
            ["IPv6 address type, loopback", requestForV6([0, 0, 0, 0, 0, 0, 0, 1], 80), "0:0:0:0:0:0:0:1"],
            ["IPv6 address type, mapped", requestForV6([0, 0, 0, 0, 0, 0xff_ff, 0x7f00, 1], 80), "0:0:0:0:0:ffff:7f00:1"],
        ])("refuses %s, without a lookup and without a dial", async (_label, request, host) => {
            const { code } = await exchange(request, { resolve: resolverOf({}) });

            expect(code).toBe(REPLY_NOT_ALLOWED);
            expect(dials).toStrictEqual([]);
            expect(lookups).toStrictEqual([]);
            expect(refusals).toStrictEqual([{ host, port: 80, reason: "address-not-public" }]);
        });

        it("connects to a public literal, of either family, once, to that address", async () => {
            const v4 = await exchange(requestFor(PUBLIC, 443), { resolve: resolverOf({}) });
            const v6 = await exchange(requestForV6([0x2606, 0x4700, 0, 0, 0, 0, 0, 0x1111], 443));

            expect(v4.code).toBe(REPLY_OK);
            expect(v6.code).toBe(REPLY_OK);
            expect(dials).toStrictEqual([`${PUBLIC}:443`, "2606:4700:0:0:0:0:0:1111:443"]);
        });
    });

    describe("a name that is not public by its look", () => {
        it.each(["localhost", "foo.localhost", "printer.local", "metadata.google.internal", "intranet", "router.lan", "LOCALHOST", "localhost."])(
            "refuses %s without a lookup",
            async (host) => {
                const { code } = await exchange(requestFor(host, 80), { resolve: resolverOf({ [host.toLowerCase()]: [PUBLIC] }) });

                expect(code).toBe(REPLY_NOT_ALLOWED);
                expect(lookups).toStrictEqual([]);
                expect(dials).toStrictEqual([]);
                expect(refusals.map(({ reason }) => reason)).toStrictEqual(["name-not-public"]);
            },
        );

        it("refuses a name with characters no host name has", async () => {
            const { code } = await exchange(requestFor("a b.test", 80), { resolve: resolverOf({}) });

            expect(code).toBe(REPLY_NOT_ALLOWED);
            expect(refusals.map(({ reason }) => reason)).toStrictEqual(["invalid-host"]);
        });

        it("refuses port 0", async () => {
            const { code } = await exchange(requestFor("site.test", 0), { resolve: resolverOf({ "site.test": [PUBLIC] }) });

            expect(code).toBe(REPLY_NOT_ALLOWED);
            expect(refusals.map(({ reason }) => reason)).toStrictEqual(["port-zero"]);
            expect(dials).toStrictEqual([]);
        });

        it("hands the listener the host as the browser asked for it (lower case, no brackets, no trailing dot) and nothing of the request", async () => {
            await exchange(requestFor("[::1]", 80), { resolve: resolverOf({}) });
            await exchange(requestFor("Foo.Localhost.", 8080));

            expect(refusals).toStrictEqual([
                { host: "::1", port: 80, reason: "address-not-public" },
                { host: "foo.localhost", port: 8080, reason: "name-not-public" },
            ]);
        });
    });

    describe("the protocol", () => {
        it("answers command not supported for BIND and UDP ASSOCIATE, and dials nothing", async () => {
            const bind = await exchange(requestFor("site.test", 80, 2), { resolve: resolverOf({ "site.test": [PUBLIC] }) });
            const udp = await exchange(requestFor("site.test", 80, 3));

            expect(bind.code).toBe(REPLY_COMMAND);
            expect(udp.code).toBe(REPLY_COMMAND);
            expect(dials).toStrictEqual([]);
        });

        it("answers address type not supported for one it does not know", async () => {
            const { code } = await exchange(Buffer.from([5, 1, 0, 9, 1, 2, 3, 4, 0, 80]), { resolve: resolverOf({}) });

            expect(code).toBe(REPLY_ADDRESS_TYPE);
        });

        it("answers a failure for another version", async () => {
            const { code } = await exchange(Buffer.from([4, 1, 0, 1, 1, 2, 3, 4, 0, 80]), { resolve: resolverOf({}) });

            expect(code).toBe(REPLY_FAILURE);
        });

        it("says no acceptable method when the client does not offer 'no authentication'", async () => {
            const socket = await open((await start()).port);

            socket.write(Buffer.from([5, 1, 2]));

            expect([...(await readBytes(socket, 2))]).toStrictEqual([5, 0xff]);
        });

        it("takes a greeting and a request that arrive in pieces, one byte at a time", async () => {
            const socket = await open((await start({ resolve: resolverOf({ "site.test": [PUBLIC] }) })).port);
            const bytes = Buffer.concat([greeting, requestFor("site.test", 80)]);

            for (const byte of bytes) {
                socket.write(Buffer.from([byte]));
                // eslint-disable-next-line no-await-in-loop -- one byte after the other
                await new Promise((resolve) => {
                    setImmediate(resolve);
                });
            }

            const answer = await readBytes(socket, 12);

            expect([...answer.subarray(0, 2)]).toStrictEqual([5, 0]);
            expect(answer[3]).toBe(0);
            expect(dials).toStrictEqual([`${PUBLIC}:80`]);
        });
    });

    describe("its bounds", () => {
        it("drops a client that does not finish the handshake in time, however slowly it sends", async () => {
            const socket = await open((await start({ handshakeTimeoutMs: 150 })).port);
            const closed = new Promise<void>((resolve) => {
                socket.once("close", () => {
                    resolve();
                });
            });

            socket.write(Buffer.from([5]));
            await new Promise((resolve) => {
                // repo-rule-disable-next-line real-delay-in-test -- a client that sends slowly is what this test is about
                setTimeout(resolve, 60);
            });
            socket.write(Buffer.from([1]));
            await closed;
        });

        it("drops a client that sends more than any handshake holds", async () => {
            const socket = await open((await start()).port);
            const closed = new Promise<void>((resolve) => {
                socket.once("close", () => {
                    resolve();
                });
            });

            socket.write(Buffer.alloc(2000, 5));
            await closed;
        });

        it("closes a client at once when the limit of open clients is reached, and counts it", async () => {
            const running = await start({ maxConnections: 2 });
            const first = await open(running.port);
            const second = await open(running.port);
            const third = connect({ host: "127.0.0.1", port: running.port });

            clients.push(third);
            third.on("error", () => undefined);
            await new Promise<void>((resolve) => {
                third.once("close", () => {
                    resolve();
                });
            });
            expect(running.stats().dropped).toBeGreaterThanOrEqual(1);
            expect(first.destroyed || second.destroyed).toBe(false);
        });

        it("frees a place when a client closes", async () => {
            const running = await start({ maxConnections: 1 });
            const first = await open(running.port);

            // The client connects before the proxy has accepted it, so the count is still 0 here: wait for the place to be taken.
            await vi.waitFor(() => {
                expect(running.stats().open).toBe(1);
            });

            first.destroy();
            await vi.waitFor(() => {
                expect(running.stats().open).toBe(0);
            });

            const second = await open(running.port);

            second.write(greeting);
            expect([...(await readBytes(second, 2))]).toStrictEqual([5, 0]);
        });

        it("answers ttl expired when the connection does not come in time, and gives up on the socket", async () => {
            let hung: Socket | undefined;
            const dial: Dial = () => {
                hung = new Socket();

                return hung;
            };
            const { code } = await exchange(requestFor("slow.test", 80), { attemptTimeoutMs: 80, dial, resolve: resolverOf({ "slow.test": [PUBLIC] }) });

            expect(code).toBe(REPLY_TTL_EXPIRED);
            expect(hung?.destroyed).toBe(true);
        });

        it("ends a lookup that does not answer, within the connect time", async () => {
            const resolve = async (): Promise<{ address: string; family: number }[]> =>
                new Promise(() => {
                    // Never answers.
                });
            const { code } = await exchange(requestFor("hung.test", 80), { connectTimeoutMs: 100, resolve });

            expect(code).toBe(REPLY_HOST_UNREACHABLE);
            expect(dials).toStrictEqual([]);
        });

        it("closes the connection to the site when the client goes away while it is being made", async () => {
            let pending: Socket | undefined;
            const dial: Dial = () => {
                pending = new Socket();

                return pending;
            };
            // The attempt and connect times are far longer than the wait below: only the client going away can end the attempt in time.
            const running = await start({ attemptTimeoutMs: 60_000, connectTimeoutMs: 60_000, dial, resolve: resolverOf({ "slow.test": [PUBLIC] }) });
            const socket = await open(running.port);

            socket.write(greeting);
            await readBytes(socket, 2);
            socket.write(requestFor("slow.test", 80));
            await vi.waitFor(() => {
                expect(pending).toBeDefined();
            });
            expect(pending?.destroyed).toBe(false);
            socket.destroy();
            await vi.waitFor(
                () => {
                    expect(pending?.destroyed).toBe(true);
                    expect(running.stats().open).toBe(0);
                },
                { timeout: 1000 },
            );
        });

        it("closes both sides when the site closes", async () => {
            let site: Socket | undefined;
            const siteServer = createServer((socket) => {
                site = socket;
                socket.on("error", () => undefined);
            });

            await new Promise<void>((resolve) => {
                siteServer.listen(0, "127.0.0.1", resolve);
            });

            const address = siteServer.address();
            const sitePort = typeof address === "object" && address !== null ? address.port : 0;
            const { socket } = await exchange(requestFor("site.test", 80), {
                dial: () => connect({ host: "127.0.0.1", port: sitePort }),
                resolve: resolverOf({ "site.test": [PUBLIC] }),
            });
            const closed = new Promise<void>((resolve) => {
                socket.once("close", () => {
                    resolve();
                });
            });

            await vi.waitFor(() => {
                expect(site).toBeDefined();
            });
            site?.destroy();
            await closed;
            await vi.waitFor(() => {
                expect(proxy?.stats().open).toBe(0);
            });
            await new Promise<void>((resolve) => {
                siteServer.close(() => {
                    resolve();
                });
            });
        });

        it("closes a tunnel that carries nothing for the idle time", async () => {
            const { socket } = await exchange(requestFor("site.test", 80), { idleTimeoutMs: 120, resolve: resolverOf({ "site.test": [PUBLIC] }) });
            const closed = new Promise<void>((resolve) => {
                socket.once("close", () => {
                    resolve();
                });
            });

            await closed;
        });

        it("stops listening and closes every tunnel when it is stopped, and can be stopped twice", async () => {
            const running = await start({ resolve: resolverOf({ "site.test": [PUBLIC] }) });
            const { socket } = await exchange(requestFor("site.test", 80));
            const closed = new Promise<void>((resolve) => {
                socket.once("close", () => {
                    resolve();
                });
            });

            await running.stop();
            await running.stop();
            await closed;
            await expect(
                new Promise<void>((resolve, reject) => {
                    const late = connect({ host: "127.0.0.1", port: running.port });

                    late.once("connect", () => {
                        late.destroy();
                        resolve();
                    });
                    late.once("error", reject);
                }),
            ).rejects.toMatchObject({ code: "ECONNREFUSED" });
        });

        it("counts what it did", async () => {
            const running = await start({ resolve: resolverOf({ "site.test": [PUBLIC] }) });

            await exchange(requestFor("site.test", 80));
            await exchange(requestFor("localhost", 80));

            expect(running.stats()).toMatchObject({ established: 1, refused: { "address-not-public": 0, "name-not-public": 1 } });
        });
    });

    describe("a client that never closes its side", () => {
        it.each([
            ["a refusal", requestFor("localhost", 80), undefined],
            ["a failed lookup", requestFor("gone.test", 80), undefined],
            ["a request it cannot serve", requestFor("site.test", 80, 2), undefined],
        ])("is closed after %s, and its place is free again", async (_label, request) => {
            const running = await start({ lingerMs: 150, maxConnections: 1, resolve: resolverOf({}) });
            const { code, socket } = await exchange(request);

            expect(code).toBeDefined();
            // The socket does not close its side: nothing here ends it.
            expect(socket.destroyed).toBe(false);
            expect(running.stats().open).toBe(1);
            await vi.waitFor(() => {
                expect(running.stats().open).toBe(0);
            });

            const next = await open(running.port);

            next.write(greeting);
            expect([...(await readBytes(next, 2))]).toStrictEqual([5, 0]);
        });

        it("is closed after a refused authentication method too", async () => {
            const running = await start({ lingerMs: 150 });
            const socket = await open(running.port);

            socket.write(Buffer.from([5, 1, 2]));
            expect([...(await readBytes(socket, 2))]).toStrictEqual([5, 0xff]);
            await vi.waitFor(() => {
                expect(running.stats().open).toBe(0);
            });
        });

        it("is closed after a connect that failed, too", async () => {
            const running = await start({ dial: () => connect({ host: "127.0.0.1", port: 1 }), lingerMs: 150, resolve: resolverOf({ "down.test": [PUBLIC] }) });
            const { code } = await exchange(requestFor("down.test", 80));

            expect(code).toBe(5);
            await vi.waitFor(() => {
                expect(running.stats().open).toBe(0);
            });
        });
    });

    describe("the lookups", () => {
        it("keeps a judged answer for its time and no longer, and the dial uses only that judged address", async () => {
            let now = 1000;
            let answer = [PUBLIC];
            const resolve = resolverOf({ "site.test": () => answer });
            const lookup = createPinnedLookup({ now: () => now, positiveMs: 10_000, resolve });

            await start({ lookup });
            expect((await exchange(requestFor("site.test", 80))).code).toBe(REPLY_OK);

            // Now the name answers loopback: inside the kept time it is still dialled at the address that was judged public, never at the new one.
            answer = ["127.0.0.1"];
            now += 5000;
            expect((await exchange(requestFor("site.test", 80))).code).toBe(REPLY_OK);
            expect(lookups).toStrictEqual(["site.test"]);
            expect(dials).toStrictEqual([`${PUBLIC}:80`, `${PUBLIC}:80`]);

            now += 6000;
            expect((await exchange(requestFor("site.test", 80))).code).toBe(REPLY_NOT_ALLOWED);
            expect(lookups).toStrictEqual(["site.test", "site.test"]);
        });

        it("never keeps a judged-public answer longer than 30 seconds, whatever it is asked to", async () => {
            let now = 0;
            const resolve = resolverOf({ "site.test": [PUBLIC] });
            const lookup = createPinnedLookup({ now: () => now, positiveMs: 3_600_000, resolve });

            await lookup.lookup("site.test");
            now = 29_000;
            await lookup.lookup("site.test");
            expect(lookups).toHaveLength(1);
            now = 31_000;
            await lookup.lookup("site.test");
            expect(lookups).toHaveLength(2);
        });

        it("keeps a refusal and a failed lookup for their own, shorter, time", async () => {
            let now = 0;
            const resolve = resolverOf({ "private.test": ["10.0.0.1"] });
            const lookup = createPinnedLookup({ negativeMs: 5000, now: () => now, resolve });

            expect(await lookup.lookup("private.test")).toStrictEqual({ refusal: true });
            expect(await lookup.lookup("gone.test")).toStrictEqual({ failure: true });
            now = 4000;
            await lookup.lookup("private.test");
            await lookup.lookup("gone.test");
            expect(lookups).toStrictEqual(["private.test", "gone.test"]);
            now = 6000;
            await lookup.lookup("private.test");
            expect(lookups).toStrictEqual(["private.test", "gone.test", "private.test"]);
        });

        it("shares one lookup between connections that ask for the same name at once", async () => {
            let release: () => void = () => undefined;
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            const resolve = async (hostname: string): Promise<{ address: string; family: number }[]> => {
                lookups.push(hostname);
                await gate;

                return [{ address: PUBLIC, family: 4 }];
            };
            const lookup = createPinnedLookup({ resolve });
            const answers = [lookup.lookup("same.test"), lookup.lookup("same.test"), lookup.lookup("same.test")];

            release();
            expect((await Promise.all(answers)).every((answer) => "addresses" in answer)).toBe(true);
            expect(lookups).toStrictEqual(["same.test"]);
        });

        it("runs only so many lookups at once, queues the next, and fails what the queue cannot hold", async () => {
            const releases: (() => void)[] = [];
            const resolve = async (hostname: string): Promise<{ address: string; family: number }[]> => {
                lookups.push(hostname);
                await new Promise<void>((done) => {
                    releases.push(done);
                });

                return [{ address: PUBLIC, family: 4 }];
            };
            const lookup = createPinnedLookup({ maxConcurrent: 2, maxQueued: 1, resolve });
            const first = lookup.lookup("a.test");
            const second = lookup.lookup("b.test");
            const third = lookup.lookup("c.test");
            const fourth = lookup.lookup("d.test");

            // The fourth found no place in the queue and failed at once, without a lookup.
            expect(await fourth).toStrictEqual({ failure: true });
            await vi.waitFor(() => {
                expect(lookups).toStrictEqual(["a.test", "b.test"]);
            });
            expect(lookup.stats().active).toBe(3);

            releases[0]?.();
            await first;
            await vi.waitFor(() => {
                expect(lookups).toStrictEqual(["a.test", "b.test", "c.test"]);
            });
            releases[1]?.();
            releases[2]?.();
            await Promise.all([second, third]);
            expect(lookup.stats().active).toBe(0);
        });

        it("keeps its place for a lookup that outlives the connect timer, and says so", async () => {
            const resolve = async (): Promise<{ address: string; family: number }[]> =>
                new Promise(() => {
                    // Never answers: the thread stays busy.
                });
            const lookup = createPinnedLookup({ resolve });
            await start({ connectTimeoutMs: 80, lookup });

            const { code } = await exchange(requestFor("hung.test", 80));

            expect(code).toBe(REPLY_HOST_UNREACHABLE);
            expect(lookup.stats().active).toBe(1);
        });

        it("makes a connection wait its turn behind a full set of lookups, and answers host unreachable when its own time is up", async () => {
            const resolve = async (): Promise<{ address: string; family: number }[]> =>
                new Promise(() => {
                    // Never answers.
                });
            const lookup = createPinnedLookup({ maxConcurrent: 1, resolve });

            void lookup.lookup("busy.test");
            await start({ connectTimeoutMs: 80, lookup });

            const { code } = await exchange(requestFor("waits.test", 80));

            expect(code).toBe(REPLY_HOST_UNREACHABLE);
            expect(dials).toStrictEqual([]);
        });
    });

    describe("the pool: a proxy for each browser", () => {
        const pools: ReturnType<typeof createPinnedProxyPool>[] = [];

        afterEach(async () => {
            await Promise.all(pools.splice(0).map(async (pool) => pool.stop()));
        });

        const poolOf = (options: Parameters<typeof createPinnedProxyPool>[0] = {}): ReturnType<typeof createPinnedProxyPool> => {
            const pool = createPinnedProxyPool({ dial: echoDial, resolve: resolverOf({ "site.test": [PUBLIC] }), ...options });

            pools.push(pool);

            return pool;
        };

        it("starts a proxy of its own for each lease, each with its own connection limit, and stops it on release", async () => {
            const pool = poolOf({ maxConnections: 1 });
            const first = await pool.acquire();
            const second = await pool.acquire();

            expect(first.port).not.toBe(second.port);
            expect([...pool.ports()].sort((a, b) => a - b)).toStrictEqual([first.port, second.port].sort((a, b) => a - b));

            // One browser fills its own proxy; the other browser's proxy is not touched by it.
            const held = await open(first.port);
            const refusedPlace = connect({ host: "127.0.0.1", port: first.port });

            clients.push(refusedPlace);
            refusedPlace.on("error", () => undefined);
            await new Promise<void>((resolve) => {
                refusedPlace.once("close", () => {
                    resolve();
                });
            });

            const other = await open(second.port);

            other.write(greeting);
            expect([...(await readBytes(other, 2))]).toStrictEqual([5, 0]);
            expect(held.destroyed).toBe(false);

            await first.release();
            await first.release();
            expect(pool.ports()).toStrictEqual([second.port]);
            expect(pool.stats().dropped).toBeGreaterThanOrEqual(1);
        });

        it("tells which proxy refused an address", async () => {
            const heard: (ProxyRefusal & { proxyPort: number })[] = [];
            const pool = poolOf({ onRefused: (refusal) => heard.push(refusal) });
            const first = await pool.acquire();
            const second = await pool.acquire();

            for (const lease of [first, second]) {
                const socket = await open(lease.port);

                socket.write(greeting);
                await readBytes(socket, 2);
                socket.write(requestFor("localhost", 80));
                await readBytes(socket, 10);
            }

            expect(heard).toStrictEqual([
                { host: "localhost", port: 80, proxyPort: first.port, reason: "name-not-public" },
                { host: "localhost", port: 80, proxyPort: second.port, reason: "name-not-public" },
            ]);
            expect(pool.stats().refused["name-not-public"]).toBe(2);
        });

        it("hands out no more proxies than it may, and none after it was stopped", async () => {
            const pool = poolOf({ maxProxies: 2 });
            const first = await pool.acquire();

            await pool.acquire();
            await expect(pool.acquire()).rejects.toThrow("no pinning proxy for another browser");
            await first.release();
            await expect(pool.acquire()).resolves.toBeDefined();
            await pool.stop();
            await expect(pool.acquire()).rejects.toThrow("no pinning proxy for another browser");
            expect(pool.ports()).toStrictEqual([]);
        });

        it("shares one lookup and one limit between its proxies", async () => {
            const pool = poolOf({ lookup: { positiveMs: 10_000 } });
            const first = await pool.acquire();
            const second = await pool.acquire();

            for (const lease of [first, second]) {
                const socket = await open(lease.port);

                socket.write(greeting);
                await readBytes(socket, 2);
                socket.write(requestFor("site.test", 80));
                expect((await readBytes(socket, 10))[1]).toBe(REPLY_OK);
            }

            expect(lookups).toStrictEqual(["site.test"]);
        });

        it("closes what is open through a proxy when it is released", async () => {
            const pool = poolOf();
            const lease = await pool.acquire();
            const socket = await open(lease.port);
            const closed = new Promise<void>((resolve) => {
                socket.once("close", () => {
                    resolve();
                });
            });

            await lease.release();
            await closed;
        });
    });

    it("keeps a listener that throws from changing the answer", async () => {
        const { code } = await exchange(requestFor("localhost", 80), {
            onRefused: () => {
                throw new Error("a listener that fails");
            },
        });

        expect(code).toBe(REPLY_NOT_ALLOWED);
    });
});
