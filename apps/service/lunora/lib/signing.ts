/**
 * Signed links for mail: an unsubscribe link carries no session, so what it may do is fixed by an HMAC over the
 * organisation, site and address it names. Web Crypto only (runs on Workers and in Node tests).
 */

const encoder = new TextEncoder();

const toHex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const key = async (secret: string): Promise<CryptoKey> => crypto.subtle.importKey("raw", encoder.encode(secret), { hash: "SHA-256", name: "HMAC" }, false, ["sign"]);

export const sign = async (secret: string, purpose: string, ...parts: string[]): Promise<string> =>
    toHex(await crypto.subtle.sign("HMAC", await key(secret), encoder.encode([purpose, ...parts].join("\u0000"))));

/** Constant-time comparison of the expected signature with the one a link carries. */
export const verify = async (secret: string, signature: string, purpose: string, ...parts: string[]): Promise<boolean> => {
    const expected = await sign(secret, purpose, ...parts);

    if (expected.length !== signature.length) {
        return false;
    }

    let difference = 0;

    for (let index = 0; index < expected.length; index += 1) {
        difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
    }

    return difference === 0;
};
