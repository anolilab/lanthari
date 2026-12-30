import type { A11yPage } from "@/lib/site-check/a11y/types";

/**
 * What the logged-in step knows, as plain data (no browser, no server code), so the rules and the report read it and a rule is tested
 * with a hand-written scan.
 *
 * `LoginCredentials` holds the password. It exists only in memory, from the request body to the end of the step: it is never written
 * into a ticket, a result, a log or an error. `LoggedInScan` is what the step hands on, and holds no credential.
 */

/** The most pages read behind the login in one run. */
const MAX_LOGIN_PAGES = 10;

interface SuccessCheck {
    kind: "selector" | "url-prefix";
    value: string;
}

interface LoginCredentials {
    loginUrl: string;
    password: string;
    passwordSelector?: string | undefined;
    submitSelector?: string | undefined;
    successCheck: SuccessCheck;
    username: string;
    usernameSelector?: string | undefined;
}

/** What the service sends: the details and the paths to read after the login. */
interface LoginRequest {
    credentials: LoginCredentials;
    /** Paths on the site's origin, at most `MAX_LOGIN_PAGES`. */
    paths: string[];
}

/** What the login came to. Fixed codes: the step never says more than this. */
type LoginOutcome = "captcha" | "form-not-found" | "ok" | "success-check-failed" | "two-factor" | "unavailable" | "unsafe-form" | "wrong-credentials";

/** Why the service did not ask for a login this time, though one is stored. */
type LoginSkip = "paused" | "unreadable" | "unsafe-link";

/** A page read behind the login: axe's result for it, and the labels of its links and buttons for the shop rules. */
interface LoggedInPage {
    /** The labels of the page's links and buttons: short texts, at most 200, never form values. */
    controls: string[];
    page: A11yPage;
}

interface LoggedInScan {
    /** True when the step logged out through a logout link at the end. */
    loggedOut: boolean;
    outcome: LoginOutcome;
    pages: LoggedInPage[];
    /** Set when the service did not ask for the login: the step did not run. */
    skipped?: LoginSkip | undefined;
}

export type { LoggedInPage, LoggedInScan, LoginCredentials, LoginOutcome, LoginRequest, LoginSkip, SuccessCheck };
export { MAX_LOGIN_PAGES };
