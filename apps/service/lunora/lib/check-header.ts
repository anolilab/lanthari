/**
 * The header a verified site's checks send to the site's own host (`X-Lanthari-Check`), so the owner can write a rule in their bot protection:
 * "if the header equals this value, let the request through". The value is a secret that skips the bot checks of this one site.
 *
 * What is here is pure: the name, the shape of a value, and a new one. Storing it sealed is `lunora/check-header.ts`, reading it for a run is
 * `lib/check-header-run.ts`. Nothing here logs, stores or returns a value in an error.
 */

/** The one header name; the engine accepts only this (`^X-Lanthari-Check$`). */
export const CHECK_HEADER_NAME = "X-Lanthari-Check";

/** The kind the value is sealed under (`lib/secret-box.ts`); the site id is the associated data. */
export const SEAL_KIND = "check-header";

/** What the engine accepts as a value (`checkHeader.value` of its request). A value that is not of this shape is never sent. */
const VALUE_SHAPE = /^[\w-]{32,64}$/;

/** What a check's request to the engine carries; `name` is the fixed one. */
export interface CheckHeader {
    name: typeof CHECK_HEADER_NAME;
    value: string;
}

export const isCheckHeaderValue = (value: unknown): value is string => typeof value === "string" && VALUE_SHAPE.test(value);

/** The header as the engine takes it, or `undefined` for anything that does not have its shape. */
export const checkHeaderOf = (value: unknown): CheckHeader | undefined => (isCheckHeaderValue(value) ? { name: CHECK_HEADER_NAME, value } : undefined);

/** 32 random bytes as base64url: 43 characters, from Web Crypto. */
export const newCheckHeaderValue = (): string => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCodePoint(byte);
    }

    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
