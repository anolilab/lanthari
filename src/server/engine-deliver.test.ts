import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportRequest } from "@/lib/site-check/fetch.server";
import { signBody, signLength } from "@/server/engine-auth";
import type { DeliverInput } from "@/server/engine-deliver";
import { deliver, deliverableUrl, parseDeliverInput, TIMEOUT_MS } from "@/server/engine-deliver";
import { createEngineServer } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

const PUBLIC = [{ address: "93.184.216.34", family: 4 }];
const HEADERS = { "content-type": "application/json", "x-lanthari-signature": "t=1,v1=abc" };
const BODY = '{"event":"findings.new","note":"  spaced   body  "}';

const resolver =
    (table: Record<string, { address: string; family: number }[]>): Resolver =>
    async (hostname) =>
        table[hostname] ?? [];

const answerBody = async function* answerBody(parts: Uint8Array[]): AsyncGenerator<Uint8Array> {
    for (const part of parts) {
        yield part;
    }
};

/** An answer that never ends: every pull of it is counted. */
const endlessBody = async function* endlessBody(onPull: () => void): AsyncGenerator<Uint8Array> {
    for (;;) {
        onPull();
        yield new Uint8Array(1024);
    }
};

/** A transport that answers with `status` and keeps what it was asked to send. */
const answering = (status: number, headers: Record<string, string> = {}) => {
    const calls: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        calls.push(request);

        return { body: answerBody([new TextEncoder().encode("ok")]), headers, status };
    };

    return { calls, transport };
};

const input = (url: string): DeliverInput => {
    return { body: BODY, headers: HEADERS, url };
};

describe("deliver: the destination guard", () => {
    // Each of these must be refused before any request is made; `calls` stays empty.
    it.each([
        ["a private IPv4 literal", "https://10.0.0.5/hook"],
        ["a loopback literal", "https://127.0.0.1/hook"],
        ["a link-local (metadata) literal", "https://169.254.169.254/latest/meta-data"],
        ["a public IPv4 literal", "https://93.184.216.34/hook"],
        ["an IPv6 loopback literal", "https://[::1]/hook"],
        ["a unique-local IPv6 literal", "https://[fc00::1]/hook"],
        ["a link-local IPv6 literal", "https://[fe80::1]/hook"],
        ["an IPv4-mapped IPv6 literal", "https://[::ffff:10.0.0.1]/hook"],
        ["a decimal IPv4 literal", "https://2130706433/hook"],
        // eslint-disable-next-line unicorn/prefer-https -- plain http is the case under test
        ["http", "http://hooks.example.test/hook"],
        ["another port", "https://hooks.example.test:8443/hook"],
        ["credentials in the address", "https://user:pass@hooks.example.test/hook"],
        ["a name that only means something inside a network", "https://intranet.local/hook"],
    ])("refuses %s", async (_name, url) => {
        const { calls, transport } = answering(200);

        await expect(deliver(input(url), { resolve: resolver({ "hooks.example.test": PUBLIC }), transport })).resolves.toStrictEqual({
            reason: "blocked",
            status: 0,
        });
        expect(calls).toHaveLength(0);
    });

    it.each([
        ["10/8", "10.1.2.3", 4],
        ["172.16/12", "172.16.0.9", 4],
        ["192.168/16", "192.168.1.1", 4],
        ["127/8", "127.0.0.2", 4],
        ["169.254/16", "169.254.169.254", 4],
        ["CGNAT", "100.64.0.1", 4],
        ["::1", "::1", 6],
        ["fc00::/7", "fd12::1", 6],
        ["fe80::/10", "fe80::1", 6],
        ["IPv4-mapped IPv6", "::ffff:10.0.0.1", 6],
        ["IPv4-mapped IPv6 in hex", "::ffff:a00:1", 6],
    ])("refuses a name that resolves to %s", async (_name, address, family) => {
        const { calls, transport } = answering(200);

        await expect(
            deliver(input("https://rebinder.example.test/hook"), { resolve: resolver({ "rebinder.example.test": [{ address, family }] }), transport }),
        ).resolves.toStrictEqual({ reason: "blocked", status: 0 });
        expect(calls).toHaveLength(0);
    });

    it("refuses a name when any one of its addresses is private", async () => {
        const { calls, transport } = answering(200);
        const mixed = resolver({ "mixed.example.test": [...PUBLIC, { address: "10.0.0.5", family: 4 }] });

        await expect(deliver(input("https://mixed.example.test/hook"), { resolve: mixed, transport })).resolves.toMatchObject({ reason: "blocked", status: 0 });
        expect(calls).toHaveLength(0);
    });

    it("refuses a name that does not resolve", async () => {
        const { calls, transport } = answering(200);

        await expect(deliver(input("https://nothing.example.test/hook"), { resolve: resolver({}), transport })).resolves.toMatchObject({
            reason: "blocked",
            status: 0,
        });
        expect(calls).toHaveLength(0);
    });

    it("pins the connection: a name that answers public to the guard and private to the socket is refused without connecting", async () => {
        // The real transport, with its real guarded lookup: the second resolution (the socket's) is private.
        let answers = 0;
        const rebinding: Resolver = async () => {
            answers += 1;

            return answers === 1 ? PUBLIC : [{ address: "127.0.0.1", family: 4 }];
        };

        await expect(deliver(input("https://rebinding.example.test/hook"), { resolve: rebinding })).resolves.toStrictEqual({ reason: "blocked", status: 0 });
        expect(answers).toBeGreaterThanOrEqual(2);
    });
});

describe("deliver: the request", () => {
    it("posts the body byte for byte with only the allowed headers and a fixed user agent", async () => {
        const { calls, transport } = answering(204);

        await expect(
            deliver(input("https://hooks.example.test/hook?x=1"), { resolve: resolver({ "hooks.example.test": PUBLIC }), transport }),
        ).resolves.toStrictEqual({ status: 204 });
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({ body: BODY, headers: { ...HEADERS, "user-agent": "AnolilabAlerts/1.0" }, method: "POST" });
        expect(calls[0]?.url.href).toBe("https://hooks.example.test/hook?x=1");
    });

    it("follows no redirect: a 302 is the answer, and nothing else is asked", async () => {
        const { calls, transport } = answering(302, { location: "https://127.0.0.1/admin" });

        await expect(
            deliver(input("https://hooks.example.test/hook"), { resolve: resolver({ "hooks.example.test": PUBLIC }), transport }),
        ).resolves.toStrictEqual({ status: 302 });
        expect(calls).toHaveLength(1);
    });

    it("answers a timeout as such", async () => {
        const hanging: Transport = async () => new Promise(() => {});

        await expect(
            deliver(input("https://hooks.example.test/hook"), { resolve: resolver({ "hooks.example.test": PUBLIC }), timeoutMs: 40, transport: hanging }),
        ).resolves.toStrictEqual({ reason: "timeout", status: 0 });
    });

    it("gives a delivery five seconds", () => {
        expect(TIMEOUT_MS).toBe(5000);
    });

    it("reports a transport failure without its message", async () => {
        const failing: Transport = async () => {
            throw new Error("secret detail");
        };

        await expect(
            deliver(input("https://hooks.example.test/hook"), { resolve: resolver({ "hooks.example.test": PUBLIC }), transport: failing }),
        ).resolves.toStrictEqual({ reason: "error", status: 0 });
    });

    it("reads no more than 4 KB of the answer", async () => {
        let pulled = 0;
        const endless: Transport = async () => {
            return {
                body: endlessBody(() => {
                    pulled += 1;
                }),
                headers: {},
                status: 200,
            };
        };

        await expect(
            deliver(input("https://hooks.example.test/hook"), { resolve: resolver({ "hooks.example.test": PUBLIC }), transport: endless }),
        ).resolves.toStrictEqual({ status: 200 });
        expect(pulled).toBeLessThanOrEqual(6);
    });
});

describe("the delivery request body", () => {
    it("keeps a valid one and lower-cases the header names", () => {
        expect(parseDeliverInput({ body: "{}", headers: { "Content-Type": "application/json" }, url: "https://a.example.test/" })).toStrictEqual({
            body: "{}",
            headers: { "content-type": "application/json" },
            url: "https://a.example.test/",
        });
    });

    it.each([
        ["a header that is not allowed", { body: "{}", headers: { authorization: "Bearer x" }, url: "https://a.example.test/" }],
        ["a host header", { body: "{}", headers: { host: "internal" }, url: "https://a.example.test/" }],
        ["a header value with a line break", { body: "{}", headers: { "content-type": "a\r\nx: y" }, url: "https://a.example.test/" }],
        ["a body over the cap", { body: "x".repeat(128 * 1024 + 1), headers: {}, url: "https://a.example.test/" }],
        ["no url", { body: "{}", headers: {} }],
        ["headers that are a list", { body: "{}", headers: [], url: "https://a.example.test/" }],
    ])("rejects %s", (_name, body) => {
        expect(parseDeliverInput(body)).toBeUndefined();
    });

    it("tells a deliverable address from the rest", () => {
        expect(deliverableUrl("https://hooks.example.test/a")?.hostname).toBe("hooks.example.test");
        expect(deliverableUrl("https://10.0.0.1/a")).toBeUndefined();
    });
});

describe("pOST /deliver", () => {
    const SECRET = "s".repeat(40);
    const sent: DeliverInput[] = [];
    const check = vi.fn();
    const server = createEngineServer(check, {
        deliver: async (body) => {
            sent.push(body);

            return { status: 200 };
        },
        now: () => 1_000_000,
        resolve: publicResolver,
        secrets: [SECRET],
    });
    const open = createEngineServer(check, {
        deliver: async () => {
            return { status: 200 };
        },
        now: () => 1_000_000,
        resolve: publicResolver,
        secrets: [],
    });

    const base = (target: typeof server): string => {
        const address = target.address();

        if (typeof address !== "object" || address === null) {
            throw new Error("not listening");
        }

        return `http://127.0.0.1:${String(address.port)}`;
    };
    const signed = (body: string, secret = SECRET) => {
        return {
            "content-type": "application/json",
            "x-engine-body-length": String(Buffer.byteLength(body)),
            "x-engine-length-signature": signLength(secret, "1000000", Buffer.byteLength(body)),
            "x-engine-signature": signBody(secret, "1000000", Buffer.from(body)),
            "x-engine-timestamp": "1000000",
        };
    };
    const payload = JSON.stringify({ body: BODY, headers: HEADERS, url: "https://hooks.example.test/hook" });

    beforeAll(async () => {
        await Promise.all(
            [server, open].map(
                async (target) =>
                    new Promise<void>((resolve) => {
                        target.listen(0, "127.0.0.1", resolve);
                    }),
            ),
        );
    });

    afterAll(async () => {
        await Promise.all(
            [server, open].map(
                async (target) =>
                    new Promise((resolve) => {
                        target.close(resolve);
                    }),
            ),
        );
    });

    it("delivers a signed request and answers the status", async () => {
        const response = await fetch(`${base(server)}/deliver`, { body: payload, headers: signed(payload), method: "POST" });

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ status: 200 });
        expect(sent.at(-1)?.url).toBe("https://hooks.example.test/hook");
    });

    it("refuses an unsigned request and one signed with another secret, and delivers nothing", async () => {
        const before = sent.length;
        const unsigned = await fetch(`${base(server)}/deliver`, { body: payload, headers: { "content-type": "application/json" }, method: "POST" });
        const wrong = await fetch(`${base(server)}/deliver`, { body: payload, headers: signed(payload, "w".repeat(40)), method: "POST" });

        expect(unsigned.status).toBe(401);
        expect(wrong.status).toBe(401);
        expect(sent).toHaveLength(before);
    });

    it("refuses a body changed after it was signed", async () => {
        const changed = payload.replace("hooks.example.test", "evil.example.test");
        const response = await fetch(`${base(server)}/deliver`, { body: changed, headers: signed(payload), method: "POST" });

        // A changed body no longer fills the signed length; the size check refuses it before the body signature.
        expect(response.status).toBe(400);
    });

    it("is never open: an engine with no secret refuses it", async () => {
        const response = await fetch(`${base(open)}/deliver`, { body: payload, headers: { "content-type": "application/json" }, method: "POST" });

        expect(response.status).toBe(503);
    });

    it("answers a body that is not a delivery with 400", async () => {
        const bad = JSON.stringify({ body: "{}", headers: { authorization: "x" }, url: "https://a.example.test/" });
        const response = await fetch(`${base(server)}/deliver`, { body: bad, headers: signed(bad), method: "POST" });

        expect(response.status).toBe(400);
    });
});
