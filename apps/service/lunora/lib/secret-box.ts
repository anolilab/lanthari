import { readEnv } from "./env";

/**
 * Seals a stored secret (a payout account, a webhook signing key, a site login) so the database holds no readable value.
 * AES-256-GCM with a random 12-byte nonce. The key is derived with HKDF-SHA-256 from the dedicated Worker secret
 * `DATA_ENCRYPTION_KEY`, not from the auth secret, so rotating the auth secret never destroys stored data. The `kind` is the
 * HKDF `info`: two kinds never share a key. The record id is the associated data: a blob copied to another record does not
 * open. Web Crypto only, so it runs on Workers and in Node tests.
 *
 * A missing or short secret makes `seal` throw `SECRET_BOX_UNAVAILABLE`; a caller checks `isSecretBoxAvailable` and hides
 * its feature instead of storing a secret in the clear. `open` never throws: a blob that does not open returns undefined.
 *
 * Rotating the key: a sealed text names the key it was sealed under (`v2.<key id>.<blob>`, the key id the first 4 bytes of the
 * secret's SHA-256 in hex, which tells nothing about the secret). Move the old value to `DATA_ENCRYPTION_KEY_PREVIOUS` and set
 * the new one in `DATA_ENCRYPTION_KEY`: `open` reads both, `seal` writes the new one, so a text is re-sealed the next time it is
 * saved. A `v1.` text carries no key id and is tried under both. A text no key opens is reported by the caller (`SECRET_UNREADABLE`).
 */

const SECRET_NAME = "DATA_ENCRYPTION_KEY";
const PREVIOUS_NAME = "DATA_ENCRYPTION_KEY_PREVIOUS";
const MIN_SECRET_CHARS = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 2;
const KEY_ID_BYTES = 4;

/** The error code of a seal without a usable secret. A fixed text: it never carries the secret or the plaintext. */
export const SECRET_BOX_UNAVAILABLE = "SECRET_BOX_UNAVAILABLE";

/** The error code a caller logs (never the value) when a stored sealed text is there but no key opens it. */
export const SECRET_UNREADABLE = "SECRET_UNREADABLE";

interface SecretSource {
    env?: Record<string, unknown> | undefined;
}

interface Key {
    id: string;
    secret: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const usableSecret = async (source: SecretSource, name: string): Promise<string | undefined> => {
    const secret = await readEnv(source, name);

    return secret !== undefined && secret.length >= MIN_SECRET_CHARS ? secret : undefined;
};

/** The short, public name of a secret: 4 bytes of its SHA-256, in hex. */
const keyIdOf = async (secret: string): Promise<string> => {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(secret)));

    return [...digest.subarray(0, KEY_ID_BYTES)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** The key `seal` writes with, then the one `DATA_ENCRYPTION_KEY_PREVIOUS` names, when each is usable. */
const keysOf = async (source: SecretSource): Promise<{ current?: Key; previous?: Key }> => {
    const [current, previous] = await Promise.all([usableSecret(source, SECRET_NAME), usableSecret(source, PREVIOUS_NAME)]);

    return {
        ...(current === undefined ? {} : { current: { id: await keyIdOf(current), secret: current } }),
        ...(previous === undefined ? {} : { previous: { id: await keyIdOf(previous), secret: previous } }),
    };
};

/** A 256-bit AES key for one kind, derived from the secret (HKDF-SHA-256, the kind as `info`). */
const deriveKey = async (secret: string, kind: string): Promise<CryptoKey> => {
    const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);

    return crypto.subtle.deriveKey({ hash: "SHA-256", info: encoder.encode(kind), name: "HKDF", salt: new Uint8Array(0) }, material, { length: 256, name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
};

const toBase64Url = (bytes: Uint8Array): string => {
    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCodePoint(byte);
    }

    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> | undefined => {
    if (!/^[\w-]*$/.test(text)) {
        return undefined;
    }

    try {
        const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));

        return Uint8Array.from(binary, (character) => character.codePointAt(0) ?? 0);
    } catch {
        return undefined;
    }
};

/** A sealed text taken apart: the key id it names (none for the first format) and its blob. */
const parse = (sealed: string): { blob: string; keyId?: string } | undefined => {
    const parts = sealed.split(".");

    if (parts.length === 2 && parts[0] === "v1") {
        return { blob: parts[1] as string };
    }

    if (parts.length === 3 && parts[0] === "v2" && /^[0-9a-f]{8}$/.test(parts[1] as string)) {
        return { blob: parts[2] as string, keyId: parts[1] as string };
    }

    return undefined;
};

/** The key id the current secret has (`seal` writes it into every sealed text), or undefined when there is no usable secret. */
export const currentKeyId = async (source: SecretSource): Promise<string | undefined> => (await keysOf(source)).current?.id;

/**
 * A keyed hash of `text` for `purpose`: `<key id>.<hex>`, the HMAC-SHA256 under a key derived from the current secret by HKDF with the
 * purpose as `info`. For a value that must be compared without being stored in the clear and that must not be guessable from the
 * database alone (an address is a short text with a few likely forms, so a plain hash of it can be tried out). It changes when the secret
 * does, which the key id in front shows, so a caller recomputes the hashes that name another key. Throws `SECRET_BOX_UNAVAILABLE`
 * without a usable secret.
 */
export const keyedHash = async (source: SecretSource, purpose: string, text: string): Promise<string> => {
    const { current } = await keysOf(source);

    if (current === undefined) {
        throw new Error(SECRET_BOX_UNAVAILABLE);
    }

    const material = await crypto.subtle.importKey("raw", encoder.encode(current.secret), "HKDF", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ hash: "SHA-256", info: encoder.encode(purpose), name: "HKDF", salt: new Uint8Array(0) }, material, { hash: "SHA-256", length: 256, name: "HMAC" }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));

    return `${current.id}.${[...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
};

/** True when `DATA_ENCRYPTION_KEY` is set and long enough, so a caller can hide its feature when it is not. */
export const isSecretBoxAvailable = async (source: SecretSource): Promise<boolean> => (await usableSecret(source, SECRET_NAME)) !== undefined;

/**
 * The sealed text for `plaintext`, bound to `kind` and `recordId`: `v2.<key id>.<base64url of nonce, ciphertext and tag>`.
 * Throws `SECRET_BOX_UNAVAILABLE` without a usable secret.
 */
export const seal = async (source: SecretSource, kind: string, recordId: string, plaintext: string): Promise<string> => {
    const { current } = await keysOf(source);

    if (current === undefined) {
        throw new Error(SECRET_BOX_UNAVAILABLE);
    }

    const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ additionalData: encoder.encode(recordId), iv: nonce, name: "AES-GCM", tagLength: TAG_BYTES * 8 }, await deriveKey(current.secret, kind), encoder.encode(plaintext)));
    const blob = new Uint8Array(nonce.length + encrypted.length);

    blob.set(nonce);
    blob.set(encrypted, nonce.length);

    return `v${VERSION}.${current.id}.${toBase64Url(blob)}`;
};

/** The keys that may have sealed a text: the one it names, or both for the first format, which names none. */
const candidates = (keys: { current?: Key; previous?: Key }, keyId: string | undefined): Key[] => [keys.current, keys.previous].filter((key): key is Key => key !== undefined && (keyId === undefined || key.id === keyId));

/**
 * The plaintext of a sealed text, or undefined when it does not open: another kind, another record, a changed byte, a
 * key that is not the current or the previous one, a text that is not a sealed one, or no usable secret. The reason is not told.
 */
export const open = async (source: SecretSource, kind: string, recordId: string, sealed: string): Promise<string | undefined> => {
    const parsed = parse(sealed);
    const blob = parsed === undefined ? undefined : fromBase64Url(parsed.blob);

    if (parsed === undefined || blob === undefined || blob.length < NONCE_BYTES + TAG_BYTES) {
        return undefined;
    }

    for (const key of candidates(await keysOf(source), parsed.keyId)) {
        try {
            // eslint-disable-next-line no-await-in-loop -- at most two keys, the second only when the first did not open it
            const decrypted = await crypto.subtle.decrypt(
                { additionalData: encoder.encode(recordId), iv: blob.subarray(0, NONCE_BYTES), name: "AES-GCM", tagLength: TAG_BYTES * 8 },
                await deriveKey(key.secret, kind),
                blob.subarray(NONCE_BYTES),
            );

            return decoder.decode(decrypted);
        } catch {
            // not this key: try the next one
        }
    }

    return undefined;
};

/**
 * What a stored sealed text can be judged to be without opening it (an admin list must not open payout details): `readable`
 * when it names the current or the previous key, `unreadable` when it names another key, is not a sealed text, or no key is set,
 * and `unknown` for the first format, which names no key and shows only when it is opened.
 */
export const sealedState = async (source: SecretSource, sealed: string): Promise<"readable" | "unknown" | "unreadable"> => {
    const parsed = parse(sealed);
    const keys = await keysOf(source);

    if (parsed === undefined || (keys.current === undefined && keys.previous === undefined)) {
        return "unreadable";
    }

    if (parsed.keyId === undefined) {
        return "unknown";
    }

    return candidates(keys, parsed.keyId).length > 0 ? "readable" : "unreadable";
};
