/**
 * Keeps a credential out of what the logged-in step returns. An axe snippet of a page that greets the user by name, or a form that was
 * filled in before it re-rendered, can carry the username; nothing legitimate carries the password. A string that carries a secret in any
 * form it could take on a page is masked as a whole, not cut around the secret:
 *
 * - as it is, in any case;
 * - HTML-escaped (`&amp;`, `&#64;`, `&#x40;`, with or without the semicolon), URL-encoded (`%40`, a plus for a space) or written as a script
 *   escape (`\u0040`), which the page's own markup, links and scripts use, up to two layers of them;
 * - with its punctuation and any entity taken away on both sides, so a symbol the decoders do not know cannot hide it;
 * - cut in the middle: a snippet is cut at a fixed length, so one may end with the start of a secret or begin with the end of one (four
 *   characters or more of it).
 *
 * The result is then walked once more with the same test: a string that still carries a secret makes the step fail, never leak.
 */

const MASK = "[…]";
/** A secret shorter than this is masked only as a whole string, and a cut of it is not looked for: it would eat ordinary words. */
const MIN_INLINE_CHARS = 4;

/**
 * How the strings are tested. `minCutChars` is how many characters of a secret's start or end, standing at the end or the start of a string, count as the secret cut in the middle. The
 * login's details use `MIN_INLINE_CHARS`. A long random value (the check header) uses more: four characters of it are found in ordinary words often enough to mask a site's text for nothing.
 */
interface ScrubOptions {
    minCutChars?: number;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = { amp: "&", apos: "'", commat: "@", gt: ">", lt: "<", nbsp: " ", quot: '"' };

/** The text with HTML character references replaced by the characters they stand for: decimal and hexadecimal, with or without the closing semicolon, and the few named ones. */
const decodeEntities = (text: string): string =>
    text.replaceAll(
        /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z][a-zA-Z\d]{1,31}));?/g,
        (whole, decimal: string | undefined, hex: string | undefined, name: string | undefined) => {
            const code = decimal === undefined ? (hex === undefined ? undefined : Number.parseInt(hex, 16)) : Number.parseInt(decimal, 10);

            if (code !== undefined) {
                return code > 0 && code <= 0x10_ffff ? String.fromCodePoint(code) : whole;
            }

            return NAMED_ENTITIES[name?.toLowerCase() ?? ""] ?? whole;
        },
    );

/** Percent escapes decoded one run at a time, so one malformed `%` stops nothing after it. A plus is a space, as in a query. */
const decodeUrl = (text: string): string =>
    text.replaceAll("+", " ").replaceAll(/(?:%[\da-fA-F]{2})+/g, (run) => {
        try {
            return decodeURIComponent(run);
        } catch {
            return run;
        }
    });

/** `\uXXXX`, `\u{X}` and `\xXX` escapes, as a script or a JSON text spells a character. */
const decodeEscapes = (text: string): string =>
    text.replaceAll(
        /\\u\{([\da-fA-F]{1,6})\}|\\u([\da-fA-F]{4})|\\x([\da-fA-F]{2})/g,
        (whole, braced: string | undefined, four: string | undefined, two: string | undefined) => {
            const code = Number.parseInt(braced ?? four ?? two ?? "", 16);

            return Number.isNaN(code) || code > 0x10_ffff ? whole : String.fromCodePoint(code);
        },
    );

/** Only the letters and digits, lowercase, and no entity left over: what a text says when its punctuation and encoding are taken away. */
const canonical = (text: string): string =>
    text
        .toLowerCase()
        .replaceAll(/&[a-z][a-z\d]{1,31};?/g, "")
        .replaceAll(/[^\p{L}\p{N}]/gu, "");

/** The ways a text may spell what it says: itself, and every mix of the decodings, each as it is and with its punctuation taken away. */
const spellings = (text: string): string[] => {
    const decoders = [(value: string) => value, decodeEntities, decodeUrl, decodeEscapes];
    let forms = [text];

    // Up to two layers (a link inside markup inside a script): every decoder over every form found so far.
    for (let layer = 0; layer < 2; layer += 1) {
        forms = [...new Set(forms.flatMap((form) => decoders.map((decode) => decode(form))))];
    }

    return [...new Set(forms.flatMap((form) => [form.toLowerCase(), canonical(form)]))];
};

/** Whether `text` ends with the start of `secret`, or starts with the end of it, at least `MIN_INLINE_CHARS` long. */
const isCutThrough = (text: string, secret: string, minCutChars: number): boolean => {
    for (let length = Math.min(secret.length - 1, text.length); length >= minCutChars; length -= 1) {
        if (text.endsWith(secret.slice(0, length)) || text.startsWith(secret.slice(-length))) {
            return true;
        }
    }

    return false;
};

const carries = (text: string, secrets: ReadonlyArray<string>, minCutChars: number): boolean => {
    const forms = spellings(text);
    const exactForms = new Set(forms);

    return secrets.some((secret) => {
        if (secret === "") {
            return false;
        }

        // The secret as written and with its punctuation taken away: a form is compared with both, so the page's spelling of a symbol does not matter.
        const needles = [...new Set([secret.toLowerCase(), canonical(secret)])].filter((needle) => needle !== "");

        return needles.some((needle) =>
            needle.length < MIN_INLINE_CHARS ? exactForms.has(needle) : forms.some((form) => form.includes(needle) || isCutThrough(form, needle, minCutChars)),
        );
    });
};

/** The string, or a mask when it carries a secret in any form. */
const scrubString = (text: string, secrets: ReadonlyArray<string>, { minCutChars = MIN_INLINE_CHARS }: ScrubOptions = {}): string =>
    carries(text, secrets, minCutChars) ? MASK : text;

const scrubValue = (value: unknown, secrets: ReadonlyArray<string>, options: ScrubOptions): unknown => {
    if (typeof value === "string") {
        return scrubString(value, secrets, options);
    }

    if (Array.isArray(value)) {
        return value.map((entry) => scrubValue(entry, secrets, options));
    }

    if (typeof value === "object" && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [scrubString(key, secrets, options), scrubValue(entry, secrets, options)]));
    }

    return value;
};

/** True when any string of the value, a key included, still carries a secret. */
const hasSecret = (value: unknown, secrets: ReadonlyArray<string>, minCutChars: number): boolean => {
    if (typeof value === "string") {
        return carries(value, secrets, minCutChars);
    }

    if (Array.isArray(value)) {
        return value.some((entry) => hasSecret(entry, secrets, minCutChars));
    }

    return (
        typeof value === "object" &&
        value !== null &&
        Object.entries(value).some(([key, entry]) => carries(key, secrets, minCutChars) || hasSecret(entry, secrets, minCutChars))
    );
};

/** The same shape with every string that carries a secret masked. Throws when one survives, with a text that names none. */
const scrubScan = <T>(scan: T, secrets: ReadonlyArray<string>, options: ScrubOptions = {}): T => {
    const minCutChars = options.minCutChars ?? MIN_INLINE_CHARS;
    const scrubbed = scrubValue(scan, secrets, options) as T;

    // A masked string is the mask itself, which carries nothing; the JSON text is searched too, for what the walk cannot see.
    const json = JSON.stringify(scrubbed);

    if (
        hasSecret(scrubbed, secrets, minCutChars) ||
        secrets.some((secret) => secret.length >= MIN_INLINE_CHARS && (json.includes(secret) || json.includes(JSON.stringify(secret).slice(1, -1))))
    ) {
        throw new Error("credential-in-result");
    }

    return scrubbed;
};

export type { ScrubOptions };
export { scrubScan, scrubString };
