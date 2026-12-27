/**
 * What a site's login details are, as plain data and pure functions (no Worker, no database), so the checks that guard them are testable and the
 * browser can import the limits. The password is never here: this module sees the username only to mask it.
 *
 * The details are for one site: the login page and every listed path are on the site's own origin over https, so the engine can never be
 * sent to another host with the password.
 */

/** The most pages read behind the login in one run (decision 4 of plan 024). */
export const MAX_LOGIN_PATHS = 10;

const MAX_ADDRESS = 2048;
const MAX_PATH = 512;
const MAX_SELECTOR = 200;
const MAX_CREDENTIAL = 200;

/** What counts as a successful login: the address after it starts with a path, or a selector shows on the page. */
export interface SuccessCheck {
    kind: "selector" | "url-prefix";
    value: string;
}

/** What a person types in the form. */
export interface LoginInput {
    loginUrl: string;
    password: string;
    passwordSelector?: string | undefined;
    paths: string[];
    submitSelector?: string | undefined;
    successCheck: SuccessCheck;
    username: string;
    usernameSelector?: string | undefined;
}

/** The input once it is checked: the addresses are normalised, the optional fields are left out when empty. */
export interface CheckedLogin {
    loginUrl: string;
    password: string;
    passwordSelector?: string;
    paths: string[];
    submitSelector?: string;
    successCheck: SuccessCheck;
    username: string;
    usernameSelector?: string;
}

export type LoginProblem = "credentials" | "login-url" | "password-selector" | "paths" | "submit-selector" | "success-check" | "username-selector";

export type CheckedResult = { ok: true; value: CheckedLogin } | { ok: false; problem: LoginProblem };

// eslint-disable-next-line no-control-regex -- a control character in a credential or a selector is never meant
const CONTROL = /[\u0000-\u001F\u007F]/;

const isText = (value: string, limit: number): boolean => value.length > 0 && value.length <= limit && !CONTROL.test(value);

/** The address as `https://host/path?query` on `origin`, or undefined when it is on another origin, another scheme, or has credentials. */
export const sameOriginAddress = (origin: string, input: string): string | undefined => {
    const text = input.trim();

    if (text === "" || text.length > MAX_ADDRESS || CONTROL.test(text)) {
        return undefined;
    }

    let site: URL;
    let url: URL;

    try {
        site = new URL(origin);
        url = new URL(text, `${origin}/`);
    } catch {
        return undefined;
    }

    // Both must be https: a login over plain http would send the password in the clear.
    if (site.protocol !== "https:" || url.protocol !== "https:" || url.origin !== site.origin || url.username !== "" || url.password !== "") {
        return undefined;
    }

    return `${url.origin}${url.pathname}${url.search}`;
};

/** A listed page as a path with its query on `origin` (no fragment), or undefined. */
const pathOn = (origin: string, input: string): string | undefined => {
    const address = sameOriginAddress(origin, input);

    if (address === undefined) {
        return undefined;
    }

    const path = address.slice(new URL(origin).origin.length);

    return path.length <= MAX_PATH ? path : undefined;
};

const optionalSelector = (value: string | undefined): { ok: true; value: string | undefined } | { ok: false } => {
    const text = (value ?? "").trim();

    if (text === "") {
        return { ok: true, value: undefined };
    }

    return isText(text, MAX_SELECTOR) ? { ok: true, value: text } : { ok: false };
};

/**
 * Checks what a person typed against the site's origin. The first problem found is the answer; nothing about the password is in it.
 */
export const checkLoginInput = (origin: string, input: LoginInput): CheckedResult => {
    const loginUrl = sameOriginAddress(origin, input.loginUrl);

    if (loginUrl === undefined) {
        return { ok: false, problem: "login-url" };
    }

    if (!isText(input.username.trim(), MAX_CREDENTIAL) || !isText(input.password, MAX_CREDENTIAL)) {
        return { ok: false, problem: "credentials" };
    }

    const username = optionalSelector(input.usernameSelector);
    const password = optionalSelector(input.passwordSelector);
    const submit = optionalSelector(input.submitSelector);

    if (!username.ok) {
        return { ok: false, problem: "username-selector" };
    }

    if (!password.ok) {
        return { ok: false, problem: "password-selector" };
    }

    if (!submit.ok) {
        return { ok: false, problem: "submit-selector" };
    }

    const value = input.successCheck.value.trim();

    if (input.successCheck.kind === "url-prefix" ? pathOn(origin, value) === undefined : !isText(value, MAX_SELECTOR)) {
        return { ok: false, problem: "success-check" };
    }

    const paths = [...new Set(input.paths.map((path) => pathOn(origin, path)))];

    if (paths.length === 0 || paths.length > MAX_LOGIN_PATHS || paths.some((path) => path === undefined)) {
        return { ok: false, problem: "paths" };
    }

    return {
        ok: true,
        value: {
            loginUrl,
            password: input.password,
            ...(password.value === undefined ? {} : { passwordSelector: password.value }),
            paths: paths as string[],
            ...(submit.value === undefined ? {} : { submitSelector: submit.value }),
            successCheck: { kind: input.successCheck.kind, value: input.successCheck.kind === "url-prefix" ? (pathOn(origin, value) as string) : value },
            username: input.username.trim(),
            ...(username.value === undefined ? {} : { usernameSelector: username.value }),
        },
    };
};

/**
 * The username as the screen shows it: the first character, then stars, then the domain of an address (`j***@shop.example`). The rest of a
 * name that is no address is not shown.
 */
export const maskUsername = (username: string): string => {
    const name = username.trim();
    const at = name.lastIndexOf("@");
    const first = [...name][0] ?? "";

    if (at > 0 && at < name.length - 1) {
        return `${first}***${name.slice(at)}`;
    }

    return `${first}***`;
};

/** The result of the last login, as the row keeps it (for the screen and for the report). */
export const LOGIN_RESULTS = ["captcha", "form-not-found", "ok", "success-check-failed", "two-factor", "unavailable", "unsafe-form", "wrong-credentials"] as const;

export type LoginResult = (typeof LOGIN_RESULTS)[number];
