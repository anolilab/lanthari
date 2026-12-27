/**
 * Whether a cookie's name looks like a session or login cookie. The name says nothing certain about what the cookie holds. It is cut into
 * words (at separators and at changes from lower to upper case) so that `author` does not match `auth`.
 */

const WORD_BOUNDARY = /[^\dA-Za-z]+|(?<=[\da-z])(?=[A-Z])/;

/** Whole words that point to a session or login cookie. */
const KEYWORDS: ReadonlySet<string> = new Set(["auth", "jwt", "login", "sess", "sessid", "session", "sessionid", "sid", "token"]);

/** Names written as one word, for example `PHPSESSID` or `JSESSIONID`. */
const COMPOUND_ENDINGS = ["sessid", "sessionid"];

/** Anti-forgery tokens are meant to be read by scripts, so `HttpOnly` would break them. */
const ANTI_FORGERY = new Set(["csrf", "xsrf"]);

const isSessionLikeName = (name: string): boolean => {
    const words = name
        .split(WORD_BOUNDARY)
        .map((word) => word.toLowerCase())
        .filter((word) => word !== "");

    if (words.some((word) => ANTI_FORGERY.has(word))) {
        return false;
    }

    return words.some((word) => KEYWORDS.has(word) || COMPOUND_ENDINGS.some((ending) => word.endsWith(ending)));
};

export default isSessionLikeName;
