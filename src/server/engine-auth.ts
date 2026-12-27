/**
 * Who may ask the engine for a check: the service, which signs each request with a secret both sides hold
 * (`apps/service/lunora/lib/engine.ts` signs; this file verifies).
 *
 * A request carries `x-engine-timestamp` (unix milliseconds) and `x-engine-signature` (`v1=` and the hex HMAC-SHA256, under the secret,
 * of the timestamp as sent, a dot and the exact body bytes). A body changed after signing, or a request that is too old or too new,
 * does not verify. Two secrets may be configured at once, so the key can be rotated without refusing the service in between.
 *
 * That signature can only be checked once the whole body is read, so a request may also declare the body's length (`x-engine-body-length`, in
 * bytes) with a second signature (`x-engine-length-signature`: `v1l=` and the hex HMAC-SHA256 of `length:<timestamp>:<length>`, the prefix and
 * the input apart from the body signature's). That one needs no body: the engine verifies it from the headers, refuses a length over the route's
 * cap, and then reads exactly the declared bytes. The service always sends both. A request without them is the scheme of the service builds
 * before this one; it is read only up to a small default, whatever the route allows a declared length. That compatibility ends one release after
 * every service build sends the length: the engine then refuses a request without it, and the service is deployed before the engine (`apps/service/README.md`, "The engine").
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const TIMESTAMP_HEADER = "x-engine-timestamp";
const SIGNATURE_HEADER = "x-engine-signature";
const LENGTH_HEADER = "x-engine-body-length";
const LENGTH_SIGNATURE_HEADER = "x-engine-length-signature";
/** A signed request is good for this long in either direction, so a copied request cannot be replayed later. */
const MAX_SKEW_MS = 5 * 60_000;

const TIMESTAMP_FORMAT = /^\d{1,15}$/;
const SIGNATURE_FORMAT = /^v1=([0-9a-f]{64})$/;
/** A length of at most nine digits (below 1 GB): the longest a body can be declared. */
const LENGTH_FORMAT = /^\d{1,9}$/;
const LENGTH_SIGNATURE_FORMAT = /^v1l=([0-9a-f]{64})$/;

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "::1", "localhost"]);
/** The shortest secret an engine that others can reach may hold: `openssl rand -hex 32` is 64 characters. */
const MIN_SECRET_LENGTH = 32;

const macOf = (secret: string, timestamp: string, body: Uint8Array): Buffer => createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();

/**
 * The configured secrets, current first: an unset or empty variable counts as none. The previous secret counts only next to a
 * current one: it exists to rotate a key, never to be the only one (`startupRefusal` stops an engine that has only it).
 */
const engineSecrets = (env: NodeJS.ProcessEnv): string[] => {
    const current = env.ENGINE_SECRET;

    if (current === undefined || current === "") {
        return [];
    }

    return env.ENGINE_SECRET_PREVIOUS === undefined || env.ENGINE_SECRET_PREVIOUS === "" ? [current] : [current, env.ENGINE_SECRET_PREVIOUS];
};

/** The value a request is signed with, as the `x-engine-signature` header carries it. */
const signBody = (secret: string, timestamp: string, body: Uint8Array): string => `v1=${macOf(secret, timestamp, body).toString("hex")}`;

const lengthMacOf = (secret: string, timestamp: string, length: number): Buffer =>
    createHmac("sha256", secret)
        .update(`length:${timestamp}:${String(length)}`)
        .digest();

/** The value a declared body length is signed with, as the `x-engine-length-signature` header carries it. */
const signLength = (secret: string, timestamp: string, length: number): string => `v1l=${lengthMacOf(secret, timestamp, length).toString("hex")}`;

/** The declared length of the `x-engine-body-length` header, or undefined when it is not a plain number of bytes. */
const lengthOf = (value: string | undefined): number | undefined => (value !== undefined && LENGTH_FORMAT.test(value) ? Number(value) : undefined);

interface Signed {
    body: Uint8Array;
    signature: string | undefined;
    timestamp: string | undefined;
}

/** Whether the timestamp is in its format and within the clock window of `now`. */
const isFresh = (timestamp: string | undefined, now: number): timestamp is string =>
    timestamp !== undefined && TIMESTAMP_FORMAT.test(timestamp) && Math.abs(now - Number(timestamp)) <= MAX_SKEW_MS;

/**
 * The hex signature the headers carry, when both are there, in their format, and the timestamp is within the clock window; else undefined.
 * Needs no body, so a request that cannot be the service's is known before its body is read.
 */
const signatureOf = (timestamp: string | undefined, signature: string | undefined, now: number): string | undefined => {
    if (signature === undefined || !isFresh(timestamp, now)) {
        return undefined;
    }

    return SIGNATURE_FORMAT.exec(signature)?.[1];
};

/** Whether the request was signed with one of `secrets` within the clock window. Compares in constant time and gives no reason. */
const isSignedRequest = (secrets: ReadonlyArray<string>, { body, signature, timestamp }: Signed, now: number): boolean => {
    const given = signatureOf(timestamp, signature, now);

    if (given === undefined || timestamp === undefined || secrets.length === 0) {
        return false;
    }

    const givenBytes = Buffer.from(given, "hex");
    let isMatch = false;

    // Every secret is tried, so the time taken does not tell which one is current.
    for (const secret of secrets) {
        const expected = macOf(secret, timestamp, body);

        // Both are 32 bytes: the signature format admits no other length.
        if (timingSafeEqual(expected, givenBytes)) {
            isMatch = true;
        }
    }

    return isMatch;
};

interface SizedLength {
    length: number;
    signature: string | undefined;
    timestamp: string | undefined;
}

/**
 * Whether the declared length was signed with one of `secrets` for this timestamp within the clock window. Needs no body. Compares in constant
 * time over every secret and gives no reason.
 */
const isSignedLength = (secrets: ReadonlyArray<string>, { length, signature, timestamp }: SizedLength, now: number): boolean => {
    const given = LENGTH_SIGNATURE_FORMAT.exec(signature ?? "")?.[1];

    if (given === undefined || secrets.length === 0 || !isFresh(timestamp, now)) {
        return false;
    }

    const givenBytes = Buffer.from(given, "hex");
    let isMatch = false;

    for (const secret of secrets) {
        if (timingSafeEqual(lengthMacOf(secret, timestamp, length), givenBytes)) {
            isMatch = true;
        }
    }

    return isMatch;
};

const isLoopback = (host: string): boolean => LOOPBACK_HOSTS.has(host.replaceAll(/^\[|\]$/g, "").toLowerCase());

/**
 * The reason the engine must not start, or undefined. A previous secret with no current one is a rotation gone wrong that would leave
 * the engine answering anyone, so it is refused on any host. A host that others can reach needs a secret of at least `MIN_SECRET_LENGTH` characters.
 */
const startupRefusal = (host: string, env: NodeJS.ProcessEnv): string | undefined => {
    const secrets = engineSecrets(env);

    if (secrets.length === 0) {
        if (env.ENGINE_SECRET_PREVIOUS !== undefined && env.ENGINE_SECRET_PREVIOUS !== "") {
            return "ENGINE_SECRET_PREVIOUS is set without ENGINE_SECRET: set the current secret too";
        }

        return isLoopback(host) ? undefined : `ENGINE_SECRET is required when ENGINE_HOST (${host}) is not a loopback address`;
    }

    return !isLoopback(host) && secrets.some((secret) => secret.length < MIN_SECRET_LENGTH)
        ? `ENGINE_SECRET and ENGINE_SECRET_PREVIOUS must be at least ${String(MIN_SECRET_LENGTH)} characters when ENGINE_HOST (${host}) is not a loopback address`
        : undefined;
};

export {
    engineSecrets,
    isSignedLength,
    isSignedRequest,
    LENGTH_HEADER,
    LENGTH_SIGNATURE_HEADER,
    lengthOf,
    MAX_SKEW_MS,
    MIN_SECRET_LENGTH,
    SIGNATURE_HEADER,
    signatureOf,
    signBody,
    signLength,
    startupRefusal,
    TIMESTAMP_HEADER,
};
