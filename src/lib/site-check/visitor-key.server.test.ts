import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ClientSource } from "@/lib/site-check/visitor-key.server";
import visitorKey, { currentVisitorKey } from "@/lib/site-check/visitor-key.server";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const OTHER_SECRET = "another-secret-with-more-than-thirty-two-chars";

const KEY_SHAPE = /^[\da-f]{16}$/;
const ADDRESS_SEPARATOR = /[.:]/;

/** The pieces of an address that are long enough to show up in a key by chance only rarely. */
const piecesOf = (address: string): string[] => address.split(ADDRESS_SEPARATOR).filter((piece) => piece.length > 2);

describe("the name of a visitor", () => {
    it("is the same for the same address and secret, and different for another address or another secret", () => {
        expect(visitorKey(SECRET, "203.0.113.7")).toBe(visitorKey(SECRET, "203.0.113.7"));
        expect(visitorKey(SECRET, "203.0.113.7")).not.toBe(visitorKey(SECRET, "203.0.113.8"));
        expect(visitorKey(SECRET, "203.0.113.7")).not.toBe(visitorKey(OTHER_SECRET, "203.0.113.7"));
    });

    it.each(["203.0.113.7", "2001:db8:85a3::8a2e:370:7334", "unknown"])("is 16 hex characters that hold no part of %s", (address) => {
        const key = visitorKey(SECRET, address);

        expect(key).toMatch(KEY_SHAPE);
        expect(piecesOf(address).filter((piece) => key.includes(piece))).toStrictEqual([]);
    });

    it("is not the plain hash of the address: without the secret it cannot be worked out by hashing every address", () => {
        expect(visitorKey(SECRET, "203.0.113.7")).not.toBe(createHash("sha256").update("203.0.113.7").digest("hex").slice(0, 16));
    });
});

describe("the visitor of the current request", () => {
    /** What the request holds: the headers it carries and the address of its socket. */
    const request = { headers: new Map<string, string>(), socket: undefined as string | undefined };
    const client: ClientSource = { header: (name) => request.headers.get(name), socket: () => request.socket };

    afterEach(() => {
        request.headers.clear();
        request.socket = undefined;
        vi.unstubAllEnvs();
    });

    const visitor = (): string | undefined => currentVisitorKey(SECRET, client);

    /** The visitor of a request that comes from this address through the default header. */
    const visitorAt = (address: string): string | undefined => {
        request.headers.set("x-nf-client-connection-ip", address);

        return visitor();
    };

    it("is named by the full address for IPv4, so another address is another visitor", () => {
        expect(visitorAt("203.0.113.7")).toBe(visitorKey(SECRET, "203.0.113.7"));
        expect(visitorAt("203.0.113.7")).not.toBe(visitorAt("203.0.113.8"));
    });

    it("is named by the /64 for IPv6, so every address of one network is one visitor and another network is another", () => {
        const first = visitorAt("2001:db8:85a3:1::1");

        expect(visitorAt("2001:db8:85a3:1:ffff:ffff:ffff:ffff")).toBe(first);
        expect(visitorAt("2001:DB8:85A3:0001::")).toBe(first);
        expect(visitorAt("2001:db8:85a3:2::1")).not.toBe(first);
        expect(visitorAt("2001:db9:85a3:1::1")).not.toBe(first);
    });

    it("reads an IPv4 address written as IPv6 as that IPv4 address, not as the shared all-zero network", () => {
        expect(visitorAt("::ffff:203.0.113.7")).toBe(visitorKey(SECRET, "203.0.113.7"));
        expect(visitorAt("::ffff:cb00:7107")).toBe(visitorKey(SECRET, "203.0.113.7"));
        expect(visitorAt("::ffff:203.0.113.7")).not.toBe(visitorAt("::ffff:198.51.100.23"));
    });

    it("falls back to the socket address, and ignores a header value that is not an address", () => {
        request.socket = "198.51.100.23";

        expect(visitor()).toBe(visitorKey(SECRET, "198.51.100.23"));
        expect(visitorAt("not an address")).toBe(visitorKey(SECRET, "198.51.100.23"));
        expect(visitorAt("203.0.113.7, 198.51.100.99")).toBe(visitorKey(SECRET, "198.51.100.23"));
    });

    it("reads the one header the operator names, and ignores the other: a forged header of another platform does not count", () => {
        request.headers.set("x-nf-client-connection-ip", "203.0.113.7");
        request.headers.set("cf-connecting-ip", "198.51.100.23");
        request.headers.set("x-forwarded-for", "192.0.2.1");

        expect(visitor()).toBe(visitorKey(SECRET, "203.0.113.7"));

        vi.stubEnv("SITE_CHECK_CLIENT_IP_HEADER", "CF-Connecting-IP");

        expect(visitor()).toBe(visitorKey(SECRET, "198.51.100.23"));

        // Named header absent: the forged one of the other platform is still not read; the socket is.
        request.headers.delete("cf-connecting-ip");
        request.socket = "192.0.2.77";

        expect(visitor()).toBe(visitorKey(SECRET, "192.0.2.77"));
    });

    it("has no visitor when no address can be read, instead of one shared name for everybody", () => {
        expect(visitor()).toBeUndefined();

        vi.stubEnv("SITE_CHECK_CLIENT_IP_HEADER", " ".repeat(3));
        request.headers.set("x-nf-client-connection-ip", "garbage");

        expect(visitor()).toBeUndefined();
    });

    it("uses one fixed local name in development when no address can be read, and never in production", () => {
        vi.stubEnv("NODE_ENV", "development");

        expect(visitor()).toMatch(KEY_SHAPE);
        expect(visitor()).toBe(visitor());

        vi.stubEnv("NODE_ENV", "production");

        expect(visitor()).toBeUndefined();
    });
});
