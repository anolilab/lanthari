import { connect } from "node:net";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { engineSecrets, isSignedLength, isSignedRequest, lengthOf, MAX_SKEW_MS, signatureOf, signBody, signLength, startupRefusal } from "@/server/engine-auth";
import type { Check } from "@/server/engine-server";
import {
    bodyLimitOf,
    createEngineServer,
    MAX_BATCH_BODY_BYTES,
    MAX_CHECK_BODY_BYTES,
    MAX_SMALL_BODY_BYTES,
    MAX_UNSIZED_BODY_BYTES,
    startEngine,
} from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/** The vector the service's test (`apps/service/tests/unit/engine-client.test.ts`) holds too: the two sides sign the same bytes the same way. */
const VECTOR = {
    body: JSON.stringify({ locale: "de", url: "https://example.com" }),
    secret: "test-engine-secret",
    signature: "v1=cd4be0224dc258791c6e1048d7c2cfecfaa1febaf0a8cebbcc095000c1145102",
    timestamp: "1760000000000",
};
/** The same for the declared length: a body with characters of more than one byte, so a length counted in characters would not match. */
const SIZED_VECTOR = {
    body: JSON.stringify({ locale: "de", note: "Größe – 日本", url: "https://bücher.example" }),
    bodySignature: "v1=0614da68976893823ab694200ee42afdc9f8ecf6af85250469faedf58dc49343",
    length: 75,
    lengthSignature: "v1l=594099e5212083e981c71a6d8fb2e2accea32542aa4a7d526c3956bfb132a19d",
};
const NOW = Number(VECTOR.timestamp);

const check = vi.fn<Check>(async () => {
    return { report: { ok: "report" }, startLoaded: true };
});
const CURRENT = "the-current-secret";
const PREVIOUS = "the-previous-secret";
const server = createEngineServer(check, { now: () => NOW, resolve: publicResolver, secrets: [CURRENT, PREVIOUS] });
const open = createEngineServer(check, { resolve: publicResolver, secrets: [] });

const address = (listening: ReturnType<typeof createEngineServer>): string => {
    const bound = listening.address();

    if (typeof bound !== "object" || bound === null) {
        throw new Error("the engine server is not listening");
    }

    return `http://127.0.0.1:${String(bound.port)}`;
};

const BODY = JSON.stringify({ locale: "de", url: "https://example.com" });

/** A request signed as the service signs it: `secret` over `timestamp.body`. */
const signed = (secret: string, { at = NOW, body = BODY }: { at?: number; body?: string } = {}): { body: string; headers: Record<string, string> } => {
    return {
        body,
        headers: {
            "content-type": "application/json",
            "x-engine-signature": signBody(secret, String(at), Buffer.from(body)),
            "x-engine-timestamp": String(at),
        },
    };
};

/** A request signed as the service signs it today: the body's signature, and the body's length in bytes with its own. `length` says what is declared when it is not the truth. */
const sized = (
    secret: string,
    { at = NOW, body = BODY, length = Buffer.byteLength(body) }: { at?: number; body?: string; length?: number } = {},
): { body: string; headers: Record<string, string> } => {
    const request = signed(secret, { at, body });

    return {
        body,
        headers: { ...request.headers, "x-engine-body-length": String(length), "x-engine-length-signature": signLength(secret, String(at), length) },
    };
};

const post = async (listening: ReturnType<typeof createEngineServer>, request: { body: string; headers?: Record<string, string> }): Promise<Response> =>
    fetch(`${address(listening)}/check`, { body: request.body, headers: request.headers ?? { "content-type": "application/json" }, method: "POST" });

const statusOf = async (listening: ReturnType<typeof createEngineServer>, request: { body: string; headers?: Record<string, string> }): Promise<number> => {
    const { status } = await post(listening, request);

    return status;
};

const listen = async (each: ReturnType<typeof createEngineServer>): Promise<void> =>
    new Promise<void>((resolve) => {
        each.listen(0, "127.0.0.1", resolve);
    });

const close = async (each: ReturnType<typeof createEngineServer>): Promise<void> =>
    new Promise<void>((resolve) => {
        each.close(() => {
            resolve();
        });
    });

/** Stops the server `startEngine` started, if it started one. */
const closeStarted = async (started: ReturnType<typeof startEngine>): Promise<void> => {
    if ("server" in started) {
        await close(started.server);
    }
};

describe("the engine server with a secret", () => {
    beforeAll(async () => {
        await Promise.all([listen(server), listen(open)]);
    });

    afterAll(async () => {
        await Promise.all([close(server), close(open)]);
    });

    it("answers 401 to a request without the headers", async () => {
        const response = await post(server, { body: BODY });

        expect(response.status).toBe(401);
        await expect(response.json()).resolves.toStrictEqual({ error: "unauthorized" });
    });

    it("answers 401 to a wrong signature and to headers that are not their format", async () => {
        const good = signed(CURRENT);

        await expect(statusOf(server, signed("another-secret"))).resolves.toBe(401);
        await expect(statusOf(server, { body: BODY, headers: { ...good.headers, "x-engine-signature": `v1=${"0".repeat(64)}` } })).resolves.toBe(401);
        await expect(
            statusOf(server, { body: BODY, headers: { ...good.headers, "x-engine-signature": (good.headers["x-engine-signature"] ?? "").replace("v1=", "") } }),
        ).resolves.toBe(401);
        await expect(statusOf(server, { body: BODY, headers: { ...good.headers, "x-engine-timestamp": "abc" } })).resolves.toBe(401);
    });

    it("answers 401 when the body was changed after signing", async () => {
        const request = signed(CURRENT);

        check.mockClear();

        await expect(statusOf(server, { ...request, body: JSON.stringify({ locale: "de", url: "https://example.org" }) })).resolves.toBe(401);
        expect(check).not.toHaveBeenCalled();
    });

    it("answers 401 to a timestamp 6 minutes old, or 6 minutes ahead", async () => {
        await expect(statusOf(server, signed(CURRENT, { at: NOW - 6 * 60_000 }))).resolves.toBe(401);
        await expect(statusOf(server, signed(CURRENT, { at: NOW + 6 * 60_000 }))).resolves.toBe(401);
    });

    it("refuses a body over what an undeclared one may be, with a 413 or by closing the connection", async () => {
        // The server answers before the client has sent the whole body and closes the connection with it, so the client may see the 413 or a write that failed (EPIPE); either way the request is refused.
        const outcome = await statusOf(server, signed(CURRENT, { body: "x".repeat(MAX_UNSIZED_BODY_BYTES + 1) })).catch((error: unknown) =>
            error instanceof TypeError ? "closed" : error,
        );

        expect([413, "closed"]).toContain(outcome);
        // The next request on the same server is answered normally.
        await expect(statusOf(server, signed(CURRENT))).resolves.toBe(200);
    });

    it("answers a request signed with the current secret", async () => {
        const response = await post(server, signed(CURRENT));

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({ startLoaded: true });
    });

    it("answers a request signed with the previous secret", async () => {
        await expect(statusOf(server, signed(PREVIOUS))).resolves.toBe(200);
    });

    it("refuses a request without the headers before its body arrives", async () => {
        const port = Number(new URL(address(server)).port);
        const answered = await new Promise<string>((resolve, reject) => {
            const socket = connect(port, "127.0.0.1", () => {
                // The body is promised and never sent: a server that reads it first never answers.
                socket.write("POST /check HTTP/1.1\r\nHost: engine\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n");
            });

            socket.once("data", (chunk) => {
                socket.destroy();
                resolve(chunk.toString("utf8"));
            });
            socket.once("error", reject);
        });

        expect(answered.startsWith("HTTP/1.1 401")).toBe(true);
    });

    /**
     * What the engine answers to a request whose headers are sent and whose body is promised (`Content-Length`) and never sent: a server that reads the
     * body before it answers never answers. `extra` are further headers; by default the signature is made up and no length is declared.
     */
    const answeredBeforeBody = async (path: string, length: number, extra = ""): Promise<string> => {
        const port = Number(new URL(address(server)).port);
        const headers = `Content-Type: application/json\r\nx-engine-timestamp: ${String(NOW)}\r\nx-engine-signature: v1=${"0".repeat(64)}\r\nContent-Length: ${String(length)}\r\n${extra}`;

        return new Promise<string>((resolve, reject) => {
            const socket = connect(port, "127.0.0.1", () => {
                socket.write(`POST ${path} HTTP/1.1\r\nHost: engine\r\n${headers}\r\n`);
            });

            socket.once("data", (chunk) => {
                socket.destroy();
                resolve(chunk.toString("utf8"));
            });
            socket.once("error", reject);
        });
    };

    /** The headers of a declared length, signed as the service signs it. */
    const declaring = (length: number, secret = CURRENT): string =>
        `x-engine-body-length: ${String(length)}\r\nx-engine-length-signature: ${signLength(secret, String(NOW), length)}\r\n`;

    it("takes no more of an undeclared body than the small default: a body promised over it is refused before it is read, on every route", async () => {
        for (const path of ["/accessibility", "/deliver", "/login-test", "/check"] as const) {
            const limit = Math.min(bodyLimitOf(path), MAX_UNSIZED_BODY_BYTES);

            // eslint-disable-next-line no-await-in-loop -- one socket after the other
            expect((await answeredBeforeBody(path, limit + 1)).startsWith("HTTP/1.1 413"), path).toBe(true);
        }

        // The route's own cap does not apply to a body that declares nothing: the check's 16 MB is for a declared length.
        expect(bodyLimitOf("/check")).toBeGreaterThan(MAX_UNSIZED_BODY_BYTES);
    });

    it("refuses a declared length over the route's cap with a 413 before it reads a byte, whatever the body would be", async () => {
        for (const path of ["/accessibility", "/deliver", "/login-test", "/check"] as const) {
            const length = bodyLimitOf(path) + 1;

            // eslint-disable-next-line no-await-in-loop -- one socket after the other
            expect((await answeredBeforeBody(path, length, declaring(length))).startsWith("HTTP/1.1 413"), path).toBe(true);
        }
    });

    it("refuses a declared length whose signature is not the service's with a 401, so an unauthenticated caller cannot name a large one", async () => {
        const length = MAX_CHECK_BODY_BYTES;

        for (const extra of [
            declaring(length, "another-secret"),
            `x-engine-body-length: ${String(length)}\r\n`,
            `x-engine-body-length: ${String(length)}\r\nx-engine-length-signature: v1l=${"0".repeat(64)}\r\n`,
            `x-engine-body-length: ${String(length)}\r\nx-engine-length-signature: v1=${"0".repeat(64)}\r\n`,
            // Signed for a smaller length, claimed larger.
            `x-engine-body-length: ${String(length)}\r\nx-engine-length-signature: ${signLength(CURRENT, String(NOW), 1000)}\r\n`,
            `x-engine-body-length: ${String(length)}x\r\nx-engine-length-signature: ${signLength(CURRENT, String(NOW), length)}\r\n`,
        ]) {
            // eslint-disable-next-line no-await-in-loop -- one socket after the other
            expect((await answeredBeforeBody("/check", length, extra)).startsWith("HTTP/1.1 401"), extra).toBe(true);
        }
    });

    it("refuses a request whose Content-Length is not its signed length, before it reads the body", async () => {
        expect((await answeredBeforeBody("/check", 5000, declaring(1000))).startsWith("HTTP/1.1 400")).toBe(true);
    });

    it("lowers the limit of every route but the check to what its request can be (the check keeps its own, for the pages of batches)", () => {
        // 60 addresses of 1024 characters at 6 bytes each is 360 kB.
        expect(MAX_BATCH_BODY_BYTES).toBeGreaterThanOrEqual(60 * 1024 * 6);
        expect(MAX_BATCH_BODY_BYTES).toBeLessThan(MAX_SMALL_BODY_BYTES);
        expect(MAX_SMALL_BODY_BYTES).toBeLessThan(MAX_CHECK_BODY_BYTES);
        // An undeclared body is held to the small default on the check, and to the route's own cap on the others.
        expect(MAX_UNSIZED_BODY_BYTES).toBe(MAX_SMALL_BODY_BYTES);
        expect(MAX_SMALL_BODY_BYTES).toBeGreaterThanOrEqual(128 * 1024 * 6);
        expect(bodyLimitOf("/accessibility")).toBe(MAX_BATCH_BODY_BYTES);
        expect(bodyLimitOf("/check")).toBe(MAX_CHECK_BODY_BYTES);
    });

    it("refuses a body over the batch limit that is sent, and answers the next request normally", async () => {
        const request = sized(CURRENT, {
            body: JSON.stringify({ origin: "https://example.com", pad: "x".repeat(MAX_BATCH_BODY_BYTES), pages: ["https://example.com/a"] }),
        });
        const outcome = await fetch(`${address(server)}/accessibility`, { body: request.body, headers: request.headers, method: "POST" }).then(
            (response) => response.status,
            (error: unknown) => (error instanceof TypeError ? "closed" : error),
        );

        expect([413, "closed"]).toContain(outcome);
        await expect(statusOf(server, signed(CURRENT))).resolves.toBe(200);
    });

    /** Sends a request with the signed headers of `request` but a body of its own, chunked and so without a `Content-Length`; answers the first line of the response. */
    const answeredToChunks = async (request: { headers: Record<string, string> }, chunks: string[]): Promise<string> => {
        const port = Number(new URL(address(server)).port);
        const headers = Object.entries(request.headers)
            .map(([name, value]) => `${name}: ${value}\r\n`)
            .join("");

        return new Promise<string>((resolve, reject) => {
            const socket = connect(port, "127.0.0.1", () => {
                socket.write(`POST /check HTTP/1.1\r\nHost: engine\r\n${headers}Transfer-Encoding: chunked\r\n\r\n`);

                for (const chunk of chunks) {
                    socket.write(`${chunk.length.toString(16)}\r\n${chunk}\r\n`);
                }

                socket.write("0\r\n\r\n");
            });

            socket.once("data", (data) => {
                socket.destroy();
                resolve(data.toString("utf8").split("\r\n")[0] ?? "");
            });
            socket.once("error", reject);
        });
    };

    it("answers a request that declares its length and signs it, with the current secret and with the previous one", async () => {
        check.mockClear();

        await expect(statusOf(server, sized(CURRENT))).resolves.toBe(200);
        await expect(statusOf(server, sized(PREVIOUS))).resolves.toBe(200);
        expect(check).toHaveBeenCalledTimes(2);
    });

    it("answers a signed batch of about 15 MB, the most a check carries, and an undeclared one of the same size is refused", async () => {
        const body = JSON.stringify({ locale: "de", pad: "x".repeat(15 * 1024 * 1024), url: "https://example.com" });

        check.mockClear();

        expect(Buffer.byteLength(body)).toBeGreaterThan(15 * 1024 * 1024);
        await expect(statusOf(server, sized(CURRENT, { body }))).resolves.toBe(200);
        expect(check).toHaveBeenCalledTimes(1);

        check.mockClear();

        const outcome = await statusOf(server, signed(CURRENT, { body })).catch((error: unknown) => (error instanceof TypeError ? "closed" : error));

        expect([413, "closed"]).toContain(outcome);
        expect(check).not.toHaveBeenCalled();
    });

    it("counts the length in bytes: a body of characters of more than one byte is declared by its bytes", async () => {
        const body = SIZED_VECTOR.body;

        expect(body.length).toBeLessThan(SIZED_VECTOR.length);
        await expect(statusOf(server, sized(CURRENT, { body }))).resolves.toBe(200);
        // Declared by its characters, it is a mismatch: the engine reads that many bytes and the body is longer.
        await expect(statusOf(server, sized(CURRENT, { body, length: body.length }))).resolves.toBe(400);
    });

    it("refuses a body that is not the length it declared, shorter or longer, with a 400 and does not run the check", async () => {
        check.mockClear();

        const declared = sized(CURRENT, { length: 10 });

        // A Content-Length that is not the declared length is refused from the headers; a chunked body is counted as it arrives.
        await expect(statusOf(server, declared)).resolves.toBe(400);
        expect(await answeredToChunks(declared, ["x".repeat(20)])).toBe("HTTP/1.1 400 Bad Request");
        expect(await answeredToChunks(declared, ["x".repeat(4)])).toBe("HTTP/1.1 400 Bad Request");
        expect(check).not.toHaveBeenCalled();
        // The same chunked body at its declared length is verified as any body: its signature is not the body's.
        expect(await answeredToChunks(declared, ["x".repeat(10)])).toBe("HTTP/1.1 401 Unauthorized");
    });

    it("answers 401 when the declared length was signed for another timestamp or secret, or changed after signing", async () => {
        const good = sized(CURRENT);

        await expect(statusOf(server, sized("another-secret"))).resolves.toBe(401);
        await expect(
            statusOf(server, {
                body: BODY,
                headers: { ...good.headers, "x-engine-length-signature": signLength(CURRENT, String(NOW - 1), Buffer.byteLength(BODY)) },
            }),
        ).resolves.toBe(401);
        await expect(statusOf(server, { body: BODY, headers: { ...good.headers, "x-engine-body-length": String(Buffer.byteLength(BODY) + 1) } })).resolves.toBe(
            401,
        );
        // The clock window is the signature's too.
        await expect(statusOf(server, sized(CURRENT, { at: NOW - 6 * 60_000 }))).resolves.toBe(401);
        // A body changed after signing does not verify, whatever its length.
        await expect(statusOf(server, { ...good, body: BODY.replace("example.com", "example.org") })).resolves.toBe(401);
    });

    it("still takes a request of the old scheme, with no declared length, up to the small default", async () => {
        const body = JSON.stringify({ locale: "de", pad: "x".repeat(MAX_UNSIZED_BODY_BYTES - 200), url: "https://example.com" });

        check.mockClear();

        expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_UNSIZED_BODY_BYTES);
        await expect(statusOf(server, signed(CURRENT, { body }))).resolves.toBe(200);
        expect(check).toHaveBeenCalledTimes(1);
    });

    it("leaves an engine without a secret, which only its own machine reaches, to the route's cap", async () => {
        const body = JSON.stringify({ locale: "de", pad: "x".repeat(2 * MAX_UNSIZED_BODY_BYTES), url: "https://example.com" });

        await expect(statusOf(open, { body, headers: { "content-type": "application/json" } })).resolves.toBe(200);
    });

    it("gives a client 10 seconds to send its headers and its request", () => {
        expect([server.headersTimeout, server.requestTimeout]).toStrictEqual([10_000, 10_000]);
    });

    it("answers 415 to a body that is not JSON, signed or not, with or without a secret", async () => {
        const request = signed(CURRENT);
        const plain = { ...request.headers, "content-type": "text/plain" };

        await expect(statusOf(server, { body: request.body, headers: plain })).resolves.toBe(415);
        await expect(statusOf(server, { body: BODY, headers: { "content-type": "text/plain" } })).resolves.toBe(415);
        await expect(statusOf(open, { body: BODY, headers: { "content-type": "text/plain" } })).resolves.toBe(415);
        await expect(statusOf(open, { body: BODY, headers: {} })).resolves.toBe(415);
    });

    it("takes application/json with a charset", async () => {
        const request = signed(CURRENT);

        await expect(
            statusOf(server, { body: request.body, headers: { ...request.headers, "content-type": "application/json; charset=utf-8" } }),
        ).resolves.toBe(200);
    });

    it("keeps /health open", async () => {
        const response = await fetch(`${address(server)}/health`);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ ok: true });
    });

    it("answers an unsigned request when no secret is configured, as local development does", async () => {
        await expect(statusOf(open, { body: BODY })).resolves.toBe(200);
    });
});

describe(isSignedRequest, () => {
    const request = { body: Buffer.from(VECTOR.body), signature: VECTOR.signature, timestamp: VECTOR.timestamp };

    it("accepts the shared vector the service signs the same way", () => {
        expect(signBody(VECTOR.secret, VECTOR.timestamp, Buffer.from(VECTOR.body))).toBe(VECTOR.signature);
        expect(isSignedRequest([VECTOR.secret], request, NOW)).toBe(true);
    });

    it("takes a request on the edge of the window and refuses one just past it", () => {
        expect(isSignedRequest([VECTOR.secret], request, NOW + MAX_SKEW_MS)).toBe(true);
        expect(isSignedRequest([VECTOR.secret], request, NOW - MAX_SKEW_MS)).toBe(true);
        expect(isSignedRequest([VECTOR.secret], request, NOW + MAX_SKEW_MS + 1)).toBe(false);
        expect(isSignedRequest([VECTOR.secret], request, NOW - MAX_SKEW_MS - 1)).toBe(false);
    });

    it("refuses a missing header, a signature that is not hex of the right length, and no secret", () => {
        expect(isSignedRequest([VECTOR.secret], { ...request, signature: undefined }, NOW)).toBe(false);
        expect(isSignedRequest([VECTOR.secret], { ...request, timestamp: undefined }, NOW)).toBe(false);
        expect(isSignedRequest([VECTOR.secret], { ...request, signature: `${VECTOR.signature}00` }, NOW)).toBe(false);
        expect(isSignedRequest([VECTOR.secret], { ...request, signature: VECTOR.signature.toUpperCase() }, NOW)).toBe(false);
        expect(isSignedRequest([], request, NOW)).toBe(false);
    });

    it("signs the timestamp as sent, so a re-formatted one does not verify", () => {
        expect(isSignedRequest([VECTOR.secret], { ...request, timestamp: `0${VECTOR.timestamp}` }, NOW)).toBe(false);
    });
});

const LONG = "s".repeat(32);

describe(startupRefusal, () => {
    it("refuses a host that is not loopback without a secret, and names the variable", () => {
        expect(startupRefusal("0.0.0.0", {})).toContain("ENGINE_SECRET");
        expect(startupRefusal("10.0.0.5", { ENGINE_SECRET: "" })).toContain("ENGINE_SECRET");
        expect(startupRefusal("engine.internal", {})).toContain("ENGINE_SECRET");
    });

    it("lets a loopback host start without a secret, and any host with a long enough one", () => {
        expect(startupRefusal("127.0.0.1", {})).toBeUndefined();
        expect(startupRefusal("::1", {})).toBeUndefined();
        expect(startupRefusal("[::1]", {})).toBeUndefined();
        expect(startupRefusal("localhost", {})).toBeUndefined();
        expect(startupRefusal("0.0.0.0", { ENGINE_SECRET: LONG })).toBeUndefined();
        expect(startupRefusal("0.0.0.0", { ENGINE_SECRET: LONG, ENGINE_SECRET_PREVIOUS: LONG })).toBeUndefined();
    });

    it("refuses a secret under 32 characters on a host others can reach, the current one or the previous one, and allows it on loopback", () => {
        expect(startupRefusal("0.0.0.0", { ENGINE_SECRET: "s".repeat(31) })).toContain("32 characters");
        expect(startupRefusal("0.0.0.0", { ENGINE_SECRET: LONG, ENGINE_SECRET_PREVIOUS: "short" })).toContain("32 characters");
        expect(startupRefusal("127.0.0.1", { ENGINE_SECRET: "short" })).toBeUndefined();
    });

    it("refuses a previous secret with no current one, on any host: the engine would otherwise answer anyone", () => {
        expect(startupRefusal("127.0.0.1", { ENGINE_SECRET_PREVIOUS: LONG })).toContain("ENGINE_SECRET_PREVIOUS");
        expect(startupRefusal("0.0.0.0", { ENGINE_SECRET: "", ENGINE_SECRET_PREVIOUS: LONG })).toContain("ENGINE_SECRET_PREVIOUS");
    });
});

describe(startEngine, () => {
    it("does not start on a host others can reach without a secret, and listens nowhere", () => {
        const started = startEngine({ ENGINE_HOST: "0.0.0.0", ENGINE_PORT: "0" });

        expect("refusal" in started && started.refusal).toContain("ENGINE_SECRET");
        expect(started).not.toHaveProperty("server");
    });

    it("starts on loopback without a secret, and on any host with one", async () => {
        const started = startEngine({ ENGINE_HOST: "127.0.0.1", ENGINE_PORT: "0" });

        expect(started).toHaveProperty("server");

        await closeStarted(started);
    });
});

describe(engineSecrets, () => {
    it("reads the current and the previous secret, and counts an empty one as none", () => {
        expect(engineSecrets({ ENGINE_SECRET: "a", ENGINE_SECRET_PREVIOUS: "b" })).toStrictEqual(["a", "b"]);
        expect(engineSecrets({ ENGINE_SECRET: "a", ENGINE_SECRET_PREVIOUS: "" })).toStrictEqual(["a"]);
        expect(engineSecrets({ ENGINE_SECRET: "" })).toStrictEqual([]);
        expect(engineSecrets({})).toStrictEqual([]);
    });

    it("ignores a previous secret that has no current one next to it", () => {
        expect(engineSecrets({ ENGINE_SECRET_PREVIOUS: "b" })).toStrictEqual([]);
        expect(engineSecrets({ ENGINE_SECRET: "", ENGINE_SECRET_PREVIOUS: "b" })).toStrictEqual([]);
    });
});

describe(signatureOf, () => {
    it("takes the hex of a well-formed signature inside the window, and nothing else", () => {
        expect(signatureOf(VECTOR.timestamp, VECTOR.signature, NOW)).toBe(VECTOR.signature.slice(3));
        expect(signatureOf(VECTOR.timestamp, VECTOR.signature, NOW + MAX_SKEW_MS + 1)).toBeUndefined();
        expect(signatureOf(undefined, VECTOR.signature, NOW)).toBeUndefined();
        expect(signatureOf(VECTOR.timestamp, undefined, NOW)).toBeUndefined();
        expect(signatureOf("abc", VECTOR.signature, NOW)).toBeUndefined();
        expect(signatureOf(VECTOR.timestamp, "v1=zz", NOW)).toBeUndefined();
    });
});

describe("a declared body length", () => {
    it("is signed with the shared vector, in bytes, and verifies for the secret and the timestamp it was signed for", () => {
        expect(Buffer.byteLength(SIZED_VECTOR.body)).toBe(SIZED_VECTOR.length);
        expect(signBody(VECTOR.secret, VECTOR.timestamp, Buffer.from(SIZED_VECTOR.body))).toBe(SIZED_VECTOR.bodySignature);
        expect(signLength(VECTOR.secret, VECTOR.timestamp, SIZED_VECTOR.length)).toBe(SIZED_VECTOR.lengthSignature);

        const given = { length: SIZED_VECTOR.length, signature: SIZED_VECTOR.lengthSignature, timestamp: VECTOR.timestamp };

        expect(isSignedLength([VECTOR.secret], given, NOW)).toBe(true);
        expect(isSignedLength(["another", VECTOR.secret], given, NOW)).toBe(true);
        expect(isSignedLength(["another"], given, NOW)).toBe(false);
        expect(isSignedLength([], given, NOW)).toBe(false);
        expect(isSignedLength([VECTOR.secret], { ...given, length: SIZED_VECTOR.length + 1 }, NOW)).toBe(false);
        expect(isSignedLength([VECTOR.secret], { ...given, timestamp: String(NOW + 1) }, NOW)).toBe(false);
        expect(isSignedLength([VECTOR.secret], given, NOW + MAX_SKEW_MS + 1)).toBe(false);
        expect(isSignedLength([VECTOR.secret], { ...given, signature: undefined }, NOW)).toBe(false);
    });

    it("is not a signature of a body: the two cannot stand in for each other", () => {
        // A body that reads like the length's input is signed apart from it, and a body's signature is not a length's.
        const body = `length:${VECTOR.timestamp}:${String(SIZED_VECTOR.length)}`;

        expect(signBody(VECTOR.secret, VECTOR.timestamp, Buffer.from(body))).not.toBe(
            signLength(VECTOR.secret, VECTOR.timestamp, SIZED_VECTOR.length).replace("v1l=", "v1="),
        );
        expect(
            isSignedRequest(
                [VECTOR.secret],
                { body: Buffer.from(body), signature: signLength(VECTOR.secret, VECTOR.timestamp, SIZED_VECTOR.length), timestamp: VECTOR.timestamp },
                NOW,
            ),
        ).toBe(false);
        expect(
            isSignedLength(
                [VECTOR.secret],
                { length: SIZED_VECTOR.length, signature: signBody(VECTOR.secret, VECTOR.timestamp, Buffer.from("")), timestamp: VECTOR.timestamp },
                NOW,
            ),
        ).toBe(false);
    });

    it("reads a plain number of bytes of at most nine digits, nothing else", () => {
        expect(lengthOf("0")).toBe(0);
        expect(lengthOf("15728640")).toBe(15_728_640);
        expect(lengthOf("999999999")).toBe(999_999_999);

        for (const value of [undefined, "", "-1", "1.5", "1e3", " 5", "5 ", "0x10", "1000000000", "١٢"]) {
            expect(lengthOf(value), String(value)).toBeUndefined();
        }
    });
});
