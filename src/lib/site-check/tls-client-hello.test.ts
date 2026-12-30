import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import { offersHybridGroup, supportedGroupsOf } from "@/lib/site-check/tls-client-hello";

const u16 = (value: number): Buffer => Buffer.from([value >> 8, value & 0xff]);

/** A TLS record with a ClientHello that has the given extensions, byte by byte. */
const clientHello = (extensions: Buffer[], sessionId = Buffer.alloc(0)): Buffer => {
    const body = Buffer.concat([
        u16(0x0303),
        Buffer.alloc(32),
        Buffer.from([sessionId.length]),
        sessionId,
        u16(2),
        u16(0x1301),
        Buffer.from([1, 0]),
        u16(extensions.reduce((sum, ext) => sum + ext.length, 0)),
        ...extensions,
    ]);
    const handshake = Buffer.concat([Buffer.from([0x01, 0, body.length >> 8, body.length & 0xff]), body]);

    return Buffer.concat([Buffer.from([0x16, 0x03, 0x01]), u16(handshake.length), handshake]);
};
const extension = (type: number, data: Buffer): Buffer => Buffer.concat([u16(type), u16(data.length), data]);
const groups = (...codes: number[]): Buffer => extension(0x000a, Buffer.concat([u16(codes.length * 2), ...codes.map((code) => u16(code))]));

describe("supportedGroupsOf", () => {
    it("reads the groups of the supported_groups extension, after other extensions and a session id", () => {
        const hello = clientHello(
            [extension(0x0000, Buffer.from([0, 0, 0])), groups(0x11ec, 0x001d, 0x0017), extension(0x002b, Buffer.from([2, 3, 4]))],
            Buffer.alloc(32, 7),
        );

        expect(supportedGroupsOf(hello)).toStrictEqual([0x11ec, 0x001d, 0x0017]);
    });

    it("gives an empty list for a ClientHello without the extension", () => {
        expect(supportedGroupsOf(clientHello([extension(0x0000, Buffer.from([0, 0, 0]))]))).toStrictEqual([]);
    });

    it("gives undefined for bytes that are no complete ClientHello record: empty, another record type, cut short", () => {
        const hello = clientHello([groups(0x001d)]);

        expect(supportedGroupsOf(Buffer.alloc(0))).toBeUndefined();
        expect(supportedGroupsOf(Buffer.from([0x17, 3, 3, 0, 1, 0]))).toBeUndefined();
        expect(supportedGroupsOf(hello.subarray(0, hello.length - 3))).toBeUndefined();
    });
});

describe("offersHybridGroup", () => {
    it("is what this Node's default ClientHello offers: yes with OpenSSL 3.5 or later, and the same answer every time", async () => {
        const [major = 0, minor = 0] = process.versions.openssl.split(".").map(Number);
        const offered = await offersHybridGroup();

        expect(offered).toBe(major > 3 || (major === 3 && minor >= 5));
        expect(await offersHybridGroup()).toBe(offered);
    });

    it("does not keep a ClientHello that was not read in time: it answers false at once for a while, then reads again with a second of its own, and keeps what it reads", async () => {
        const [major = 0, minor = 0] = process.versions.openssl.split(".").map(Number);
        let reads = 0;

        vi.resetModules();
        vi.doMock("node:tls", async () => {
            const actual = await vi.importActual<typeof import("node:tls")>("node:tls");

            // The first handshake writes nothing, so its read runs into the timeout.
            return {
                ...actual,
                connect: (options: Parameters<typeof actual.connect>[0]) => {
                    reads += 1;

                    return reads === 1 ? Object.assign(new EventEmitter(), { destroy: () => {} }) : actual.connect(options);
                },
            };
        });

        try {
            const fresh = await import("@/lib/site-check/tls-client-hello");

            // The clock and the one-second timer are faked; the stream and the handshake run as they are.
            vi.useFakeTimers({ toFake: ["Date", "clearTimeout", "setTimeout"] });

            const first = fresh.offersHybridGroup();
            const sharing = fresh.offersHybridGroup();

            await vi.advanceTimersByTimeAsync(1000);
            expect(await first).toBe(false);
            expect(await sharing).toBe(false);
            expect(reads).toBe(1);

            // Inside the cool-down: no new read, no wait.
            expect(await fresh.offersHybridGroup()).toBe(false);
            expect(reads).toBe(1);

            await vi.advanceTimersByTimeAsync(30_000);

            expect(await fresh.offersHybridGroup()).toBe(major > 3 || (major === 3 && minor >= 5));
            expect(reads).toBe(2);

            await fresh.offersHybridGroup();
            expect(reads).toBe(2);
        } finally {
            vi.useRealTimers();
            vi.doUnmock("node:tls");
            vi.resetModules();
        }
    });
});
