import { MAX_QUOTE_LENGTH } from "@/lib/site-check/message";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { metaContent } from "@/lib/site-check/scan/html";

/** Readers for e-mail addresses and phone numbers in meta tags and in the visible text. Heuristics, shared by SE07. */

const META_KEYS = ["description", "og:description", "twitter:description", "og:title", "twitter:title"];
const SEPARATORS = /[\s,;()<>"'|]+/;
const PHONE_CHARS = new Set("0123456789+()/.- ");
/** The longest run of phone characters that is read as one number. */
const MAX_RUN = 40;
const NON_DIGITS = /\D/g;
const LEADING_ZEROS = /^0+/;
/** The fewest digits in a phone number the rule compares. */
const MIN_DIGITS = 7;
const MAX_DIGITS = 15;
const TRAILING_DOT = /\.$/;

/** The text of the meta tags that search results and shared links show. */
const metaText = (parsed: ParsedHtml): string => META_KEYS.map((key) => metaContent(parsed, key) ?? "").join(" ");

const emailsIn = (text: string): string[] =>
    text
        .split(SEPARATORS)
        .map((token) => token.replace(TRAILING_DOT, ""))
        .filter((token) => {
            const at = token.indexOf("@");

            return at > 0 && token.indexOf(".", at) > at + 1 && token.length < MAX_QUOTE_LENGTH;
        });

/** The digits of a phone number without the country prefix marker, for comparing `+49 …` with `0…`. */
const digitsOf = (phone: string): string => phone.replaceAll(NON_DIGITS, "").replace(LEADING_ZEROS, "");

/** Runs of characters that can make up a phone number: digits, a plus, brackets, slash, dot, hyphen and space. */
const phoneRuns = (text: string): string[] => {
    const runs: string[] = [];
    let current = "";

    for (const char of text) {
        if (PHONE_CHARS.has(char)) {
            current += char;
        } else {
            runs.push(current.trim());
            current = "";
        }
    }

    runs.push(current.trim());

    return runs;
};

const phonesIn = (text: string): string[] =>
    phoneRuns(text).filter((run) => {
        const digits = digitsOf(run).length;

        return run.length <= MAX_RUN && digits >= MIN_DIGITS && digits <= MAX_DIGITS;
    });

/** True when two phone numbers end in the same digits, which makes `+49 7731 123456` and `07731 123456` one number. */
const isSamePhone = (a: string, b: string): boolean => {
    const first = digitsOf(a);
    const second = digitsOf(b);

    return first.endsWith(second) || second.endsWith(first);
};

/** Decodes a percent-encoded link target. A malformed escape in a page's markup is not an error of ours, so the raw text stays. */
const safeDecode = (value: string): string => {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

/** Phone links and mail links count as visible contact details of the page. */
const linkedContacts = (parsed: ParsedHtml, scheme: "mailto:" | "tel:"): string[] =>
    parsed.anchors
        .filter((anchor) => anchor.href.toLowerCase().startsWith(scheme))
        .map((anchor) => safeDecode(anchor.href.slice(scheme.length).split("?", 1)[0] ?? ""));

export { emailsIn, isSamePhone, linkedContacts, metaText, phonesIn };
