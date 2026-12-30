/**
 * The signature of a generic webhook delivery: `X-Lanthari-Signature: t=<unix seconds>,v1=<hex>`, the HMAC-SHA256 under the
 * channel's secret of `<t>.<body>`, the body being the exact bytes sent. A receiver recomputes it and refuses a `t` that is too old.
 */

const encoder = new TextEncoder();

const toHex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const hmac = async (secret: string, text: string): Promise<string> =>
    toHex(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", encoder.encode(secret), { hash: "SHA-256", name: "HMAC" }, false, ["sign"]), encoder.encode(text)));

export const signWebhook = async (secret: string, timestamp: number, body: string): Promise<string> => `t=${timestamp},v1=${await hmac(secret, `${timestamp}.${body}`)}`;

/** How far a signature's time may be from the receiver's clock, in seconds. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/** Whether `header` is the signature of `body` under `secret` and recent enough. The receiver's check, kept here so the tests and the docs use the same one. */
export const verifyWebhook = async (secret: string, header: string, body: string, nowSeconds: number): Promise<boolean> => {
    const parts = Object.fromEntries(header.split(",").map((part) => part.trim().split("=") as [string, string]));
    const timestamp = Number(parts["t"]);
    const given = parts["v1"];

    if (!Number.isSafeInteger(timestamp) || given === undefined || Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
        return false;
    }

    const expected = (await signWebhook(secret, timestamp, body)).split("v1=")[1] as string;

    if (expected.length !== given.length) {
        return false;
    }

    let difference = 0;

    for (let index = 0; index < expected.length; index += 1) {
        difference |= expected.charCodeAt(index) ^ given.charCodeAt(index);
    }

    return difference === 0;
};

/** A new secret for a webhook channel: 32 random bytes, base64url. Shown once, when the channel is made. */
export const newWebhookSecret = (): string => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));

    return btoa(String.fromCodePoint(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
