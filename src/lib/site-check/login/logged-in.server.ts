import type { BrowserContext, Locator, Page } from "playwright-core";

import { notScannedPage } from "@/lib/site-check/a11y/page";
import { scanPage } from "@/lib/site-check/a11y/run.server";
import type { A11yPage } from "@/lib/site-check/a11y/types";
import type { Register } from "@/lib/site-check/capture/browser-session";
import {
    challengeFacts,
    CONTEXT_OPTIONS,
    guardedPage,
    loadDocument,
    openBrowser,
    runWithinDeadline,
    withPageVerdict,
} from "@/lib/site-check/capture/browser-session";
import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { isChallengePage } from "@/lib/site-check/capture/challenge";
import type { RequestGuardOptions } from "@/lib/site-check/capture/guard";
import { createRequestGuard, GuardUnavailableError } from "@/lib/site-check/capture/guard";
import { createBannerDriver } from "@/lib/site-check/consent/banner";
import type { BannerDriver } from "@/lib/site-check/consent/driver";
import type { NotRunReason } from "@/lib/site-check/http-types";
import { scrubScan } from "@/lib/site-check/login/scrub";
import type { LoggedInPage, LoggedInScan, LoginCredentials, LoginOutcome, LoginRequest } from "@/lib/site-check/login/types";
import { MAX_LOGIN_PAGES } from "@/lib/site-check/login/types";

/**
 * Logs in to a site with a test account's username and password and reads the listed pages behind the login (plan 024).
 *
 * What it does and does not do, in the order it matters:
 *
 * - One login per run, in a browser context of its own with no stored state, closed at the end. Nothing is ever taken from a context
 *   of another run, and the context is never used for another site. No screenshot, no video, no trace, no request log and no
 *   collector is attached: the page's fields and the requests that carry the password are seen by nothing but the page.
 * - The only things clicked are the consent banner's "reject" on the login page (before the form is used; `rejectBanner`, on unless switched
 *   off), the login form's own submit control (or Enter in its password field) and a logout link at the end. The listed pages are opened by
 *   GET navigation only, and nothing on them is clicked.
 * - After the login, every request that is not a GET, HEAD or OPTIONS is refused, and so is every navigation off the site's origin. Before
 *   it, only the login form's own submit may send a POST, once, to the same origin.
 * - While the password can be typed or sent (the login page and the submit), no request of any kind reaches another origin than the site's: not a
 *   fetch, a beacon or an image of a script of the page, and not a redirect of the login POST. The banner's "reject" works on the site's own
 *   origin; a consent platform that is loaded from another origin is not reached, so a banner that depends on it is not shown and not answered.
 * - The form is refused unless it sends its fields by POST to the same origin over https: a GET form would put the password into an address.
 * - Every failure is a fixed outcome code. No error text of the browser is passed on or kept: a failed `fill` names the value in its call log.
 * - What leaves the step holds no credential: the result is scrubbed of the password and the username, then checked once more.
 */

/** The whole step, the login and the pages, stays inside this; the check's total time is reserved around it (`engine-server.ts`). */
const LOGGED_IN_BUDGET_MS = 35_000;
const NAVIGATION_TIMEOUT_MS = 8000;
const SETTLE_MS = 700;
/** After the submit: how long the success check may take to come true. */
const SUCCESS_WAIT_MS = 7000;
const SUCCESS_POLL_MS = 400;
/** Kept back for the logout and the close. */
const CLOSE_RESERVE_MS = 3500;
/** A page is not started with less time than this. */
const MIN_PAGE_MS = 3500;
const MAX_SCAN_MS = 10_000;
const MIN_SCAN_MS = 2000;
const MAX_CONTROLS = 200;
const MAX_CONTROL_CHARS = 120;
const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

const CAPTCHA =
    'iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], iframe[src*="captcha" i], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey], input[name*="captcha" i], input[id*="captcha" i], img[src*="captcha" i]';
const SECOND_FACTOR =
    'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="totp" i], input[name*="2fa" i], input[name*="mfa" i], input[id*="otp" i], input[id*="2fa" i], input[name*="verification_code" i], input[name*="authenticator" i]';
const LOGOUT_LINK = 'a[href*="logout" i], a[href*="log-out" i], a[href*="signout" i], a[href*="sign-out" i], a[href*="abmelden" i], a[href*="ausloggen" i]';
const PASSWORD_FIELD = 'input[type="password"]';

interface LoginDependencies extends RequestGuardOptions {
    /** Lets the site be on http. For tests that serve a fixture from this machine only: nothing a request carries can set it. */
    allowHttp?: boolean | undefined;
    /** Total time for the step. Defaults to 35 seconds. */
    budgetMs?: number | undefined;
    /** Makes the banner driver. Defaults to the consent capture's. */
    createDriver?: (() => BannerDriver) | undefined;
    /** The environment the browser link is judged from. Defaults to `process.env`. */
    env?: Readonly<Record<string, string | undefined>> | undefined;
    /** Answers the login page's consent banner with "reject" before the form is used. Defaults to true; false clicks nothing but the form's submit and a logout link. */
    rejectBanner?: boolean | undefined;
    /** The wait after a load for the page's scripts. Defaults to 0.7 seconds. */
    settleMs?: number | undefined;
    /** Where the browser comes from. Defaults to the endpoint in the environment, or the local browser in development. */
    source?: BrowserSource | undefined;
}

/**
 * Whether the link to the browser may carry the password: a remote browser must be reached over `wss:`, and the address must not ask for
 * session recording, which keeps the requests a session makes (payloads included) for a month at the provider. No endpoint means the
 * browser installed on this machine, which the source allows in development only.
 */
const isBrowserLinkRefused = (env: Readonly<Record<string, string | undefined>>): boolean => {
    const endpoint = env["BROWSER_WS_ENDPOINT"]?.trim();

    if (endpoint === undefined || endpoint === "") {
        return false;
    }

    try {
        const url = new URL(endpoint);

        return url.protocol !== "wss:" || /recording/i.test(url.search);
    } catch {
        return true;
    }
};

const SCAN_FAILED: LoggedInScan = { loggedOut: false, outcome: "unavailable", pages: [] };

/** True when `url` is on `origin` over https. A malformed address is not. */
const isOnOrigin = (url: string, origin: string, allowHttp = false): boolean => {
    try {
        const parsed = new URL(url);

        return parsed.origin === origin && (parsed.protocol === "https:" || (allowHttp && parsed.protocol === "http:"));
    } catch {
        return false;
    }
};

const sleep = async (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

/** Whether the locator's element is there and shown, without any error text: a failure is "no". */
const isShown = async (locator: Locator): Promise<boolean> => {
    try {
        return await locator.first().isVisible({ timeout: 500 });
    } catch {
        return false;
    }
};

const count = async (locator: Locator): Promise<number> => {
    try {
        return await locator.count();
    } catch {
        return 0;
    }
};

/** What decides which requests the context lets through, and in which phase the step is. */
interface Phase {
    /** The site may be on http (tests only, see `LoginDependencies`). */
    allowHttp: boolean;
    /** True once the login form's one POST has been let through. */
    hasPosted: boolean;
    value: "login" | "read" | "submit";
}

/**
 * Refuses what the conduct rules forbid, before the guard sees the request (a handler registered later runs first, and lets the rest
 * on with `fallback`): a navigation of the page's frame off the origin, a non-safe request after the login, and a second POST navigation.
 */
const installRules = async (context: BrowserContext, page: Page, origin: string, phase: Phase): Promise<void> => {
    await context.route("**/*", async (route) => {
        const request = route.request();
        const method = request.method();
        let isNavigation = false;

        try {
            isNavigation = request.isNavigationRequest();
        } catch {
            isNavigation = false;
        }

        const isMainFrame = isNavigation && request.frame() === page.mainFrame();

        if (isMainFrame && !isOnOrigin(request.url(), origin, phase.allowHttp)) {
            await route.abort("blockedbyclient");

            return;
        }

        if (phase.value === "read" && !SAFE_METHODS.has(method)) {
            await route.abort("blockedbyclient");

            return;
        }

        if (isNavigation && method !== "GET") {
            // The form's own submit: once, to this origin, and only while the step is submitting.
            if (phase.value !== "submit" || phase.hasPosted || !isOnOrigin(request.url(), origin, phase.allowHttp)) {
                await route.abort("blockedbyclient");

                return;
            }

            phase.hasPosted = true;
        }

        await route.fallback();
    });
    // A window the site opens is closed at once: only the one page is ever used.
    context.on("page", (opened) => {
        if (opened !== page) {
            void opened.close().catch(() => undefined);
        }
    });
    page.on("dialog", (dialog) => {
        void dialog.dismiss().catch(() => undefined);
    });
};

/** The labels of the links and buttons on the page: short, never the values of fields. Runs in the page. */
const controlLabels = (): string[] => {
    const labels: string[] = [];

    for (const element of document.querySelectorAll('a[href], button, [role="button"], input[type="submit"], input[type="button"]')) {
        const text = element instanceof HTMLInputElement ? element.value : (element.textContent ?? "");
        const label = (text || element.getAttribute("aria-label") || element.getAttribute("title") || "").replaceAll(/\s+/g, " ").trim();

        if (label !== "") {
            labels.push(label.slice(0, 120));
        }

        if (labels.length >= 200) {
            break;
        }
    }

    return labels;
};

const pageControls = async (page: Page): Promise<string[]> => {
    try {
        const labels = await page.evaluate(controlLabels);

        return (Array.isArray(labels) ? labels : [])
            .filter((label): label is string => typeof label === "string")
            .slice(0, MAX_CONTROLS)
            .map((label) => label.slice(0, MAX_CONTROL_CHARS));
    } catch {
        return [];
    }
};

interface FormFacts {
    action: string | null;
    hasForm: boolean;
    method: string | null;
}

/**
 * The password field's form, read in the page. The attributes are read as written (`getAttribute`), not through the form's properties: a
 * field named `action` or `method` inside the form would shadow those and give a wrong answer either way. Passes no value into the page.
 */
const formFacts = (element: Element): FormFacts => {
    const form = element.closest("form");

    if (form === null) {
        return { action: null, hasForm: false, method: null };
    }

    form.setAttribute("data-lanthari-form", "1");

    let action: string | null = null;

    try {
        action = new URL(form.getAttribute("action") ?? "", document.baseURI).href;
    } catch {
        action = null;
    }

    return { action, hasForm: true, method: (form.getAttribute("method") ?? "get").trim().toLowerCase() };
};

/** Marks the field a username goes into: the last text-like field before the password field in the form. Runs in the page. */
const markUsernameField = (element: Element): boolean => {
    const scope: ParentNode = element.closest("form") ?? document;
    const fields = [...scope.querySelectorAll('input:not([type]), input[type="text"], input[type="email"], input[type="tel"]')].filter((field) => {
        const input = field as HTMLInputElement;

        return !input.disabled && input.getBoundingClientRect().width > 0;
    });
    const before = fields.filter((field) => field.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
    const chosen = before.at(-1) ?? fields[0];

    chosen?.setAttribute("data-lanthari-user", "1");

    return chosen !== undefined;
};

interface SubmitFacts {
    /** Where the control sends, when it says so itself (`formaction`); null when the form's own action applies. */
    formAction: string | null;
    /** How the control sends, when it says so itself (`formmethod`); null when the form's own method applies. */
    formMethod: string | null;
    found: boolean;
    /** The control sits inside the form that was marked. */
    isInForm: boolean;
}

/** Marks the login form's own submit control and says how it sends. Runs in the page, on the password field. */
const markSubmitControl = (element: Element): SubmitFacts => {
    const control = element.closest("form")?.querySelector('button[type="submit"], input[type="submit"], button:not([type])');

    if (control === null || control === undefined) {
        return { formAction: null, formMethod: null, found: false, isInForm: true };
    }

    control.setAttribute("data-lanthari-submit", "1");

    const action = control.getAttribute("formaction");
    let formAction: string | null = null;

    try {
        formAction = action === null ? null : new URL(action, document.baseURI).href;
    } catch {
        formAction = "";
    }

    return { formAction, formMethod: control.getAttribute("formmethod")?.trim().toLowerCase() ?? null, found: true, isInForm: true };
};

/** Says whether a control the owner named sits inside the marked form, and how it sends. Runs in the page. */
const submitFactsOf = (element: Element): SubmitFacts => {
    const action = element.getAttribute("formaction");
    let formAction: string | null = null;

    try {
        formAction = action === null ? null : new URL(action, document.baseURI).href;
    } catch {
        formAction = "";
    }

    return {
        formAction,
        formMethod: element.getAttribute("formmethod")?.trim().toLowerCase() ?? null,
        found: true,
        isInForm: element.closest('[data-lanthari-form="1"]') !== null,
    };
};

interface Reader {
    isSuccess: () => Promise<boolean>;
}

const successOf = (page: Page, credentials: LoginCredentials, origin: string): Reader => {
    return {
        isSuccess: async () => {
            const { kind, value } = credentials.successCheck;

            if (kind === "selector") {
                return isShown(page.locator(value));
            }

            try {
                const url = new URL(page.url());

                return url.origin === origin && url.pathname.startsWith(new URL(value, `${origin}/`).pathname);
            } catch {
                return false;
            }
        },
    };
};

const waitForSuccess = async (reader: Reader): Promise<boolean> => {
    const deadline = Date.now() + SUCCESS_WAIT_MS;

    while (Date.now() < deadline) {
        // eslint-disable-next-line no-await-in-loop -- poll until the check comes true
        if (await reader.isSuccess()) {
            return true;
        }

        // eslint-disable-next-line no-await-in-loop -- see above
        await sleep(SUCCESS_POLL_MS);
    }

    return false;
};

/** Why a login that did not reach its success check did not: what the page shows after the submit. */
const failureOutcome = async (page: Page, passwordSelector: string): Promise<LoginOutcome> => {
    if ((await count(page.locator(CAPTCHA))) > 0) {
        return "captcha";
    }

    if (await isShown(page.locator(SECOND_FACTOR))) {
        return "two-factor";
    }

    // Still on a form with a password field: the details were not taken.
    return (await isShown(page.locator(passwordSelector))) ? "wrong-credentials" : "success-check-failed";
};

/** Opens the login page, answers its banner, finds and checks the form, fills it and submits. Returns the outcome; `ok` leaves the page logged in. */
const logIn = async (
    page: Page,
    credentials: LoginCredentials,
    origin: string,
    phase: Phase,
    dependencies: LoginDependencies,
    refusal: { isRefused: boolean },
    guarded: Parameters<typeof loadDocument>[0],
): Promise<LoginOutcome> => {
    const loaded = await loadDocument(guarded, refusal, credentials.loginUrl, NAVIGATION_TIMEOUT_MS);

    if (typeof loaded === "string") {
        return loaded === "challenge-page" ? "captcha" : "unavailable";
    }

    const settle = dependencies.settleMs ?? SETTLE_MS;

    await page.waitForTimeout(settle);

    const facts = await page.evaluate(challengeFacts);

    if (isChallengePage({ hasMarker: facts.hasMarker, headers: loaded.headers(), status: loaded.status(), textLength: facts.textLength, title: facts.title })) {
        return "captcha";
    }

    if (dependencies.rejectBanner !== false) {
        try {
            // On unless switched off (the owner's decision): the only click besides the form's own submit and the logout link.
            const answer = await (dependencies.createDriver ?? (() => createBannerDriver({ actionTimeoutMs: 4000, detectTimeoutMs: 2500 })))().reject(page);

            // After a timeout the rule may still be clicking in the page: the page is not used for a password.
            if (answer.reason === "timeout") {
                return "unavailable";
            }

            await page.waitForTimeout(settle);
        } catch {
            // The login goes on without the banner answered.
        }
    }

    const passwordSelector = credentials.passwordSelector ?? PASSWORD_FIELD;
    const password = page.locator(passwordSelector).first();

    if ((await count(page.locator(passwordSelector))) === 0) {
        return (await count(page.locator(CAPTCHA))) > 0 ? "captcha" : "form-not-found";
    }

    if ((await count(page.locator(CAPTCHA))) > 0) {
        return "captcha";
    }

    // The form is checked before anything is typed into it.
    const form = await password.evaluate(formFacts).catch(() => undefined);

    if (form === undefined || !form.hasForm || form.method !== "post" || form.action === null || !isOnOrigin(form.action, origin, phase.allowHttp)) {
        return "unsafe-form";
    }

    const hasUsernameField = credentials.usernameSelector === undefined ? await password.evaluate(markUsernameField).catch(() => false) : true;
    const username = page.locator(credentials.usernameSelector ?? '[data-lanthari-user="1"]').first();

    if (!hasUsernameField || (await count(username)) === 0) {
        return "form-not-found";
    }

    let submit: Locator | undefined;
    let submitFacts: SubmitFacts | undefined;

    if (credentials.submitSelector === undefined) {
        submitFacts = await password.evaluate(markSubmitControl).catch(() => undefined);
        submit = submitFacts?.found === true ? page.locator('[data-lanthari-submit="1"]').first() : undefined;
    } else {
        // The given control must sit inside the login form itself, or nothing is clicked.
        const own = page.locator(credentials.submitSelector).first();

        submitFacts = (await count(own)) === 0 ? undefined : await own.evaluate(submitFactsOf).catch(() => undefined);

        if (submitFacts === undefined || !submitFacts.isInForm) {
            return "unsafe-form";
        }

        submit = own;
    }

    // A control that sends on its own terms (`formmethod`, `formaction`) is held to the same rule as the form: POST, to this origin.
    if (
        submitFacts === undefined ||
        (submitFacts.formMethod !== null && submitFacts.formMethod !== "post") ||
        (submitFacts.formAction !== null && !isOnOrigin(submitFacts.formAction, origin, phase.allowHttp))
    ) {
        return "unsafe-form";
    }

    // The responses since the page was loaded (the banner's answer and the reload it causes, the waits) are judged before the credentials are typed: a page whose address was not
    // judged is not given a password, and a form that came from it is not one to submit.
    if ((await guarded.peerRefusal()) !== undefined) {
        return "unavailable";
    }

    try {
        await username.fill(credentials.username, { timeout: 4000 });
        await password.fill(credentials.password, { timeout: 4000 });
    } catch {
        // Whatever the browser says names the value it was typing: it is not kept.
        return "form-not-found";
    }

    // Again before the POST: what the typing, or a script the page runs on it, loaded in the meantime is judged too.
    if ((await guarded.peerRefusal()) !== undefined) {
        return "unavailable";
    }

    phase.value = "submit";

    try {
        if (submit === undefined) {
            await password.press("Enter", { timeout: 3000 });
        } else {
            await submit.click({ timeout: 4000 });
        }
    } catch {
        phase.value = "read";

        return "form-not-found";
    }

    await page.waitForLoadState("load", { timeout: NAVIGATION_TIMEOUT_MS }).catch(() => undefined);
    await page.waitForTimeout(settle);
    phase.value = "read";

    return (await waitForSuccess(successOf(page, credentials, origin))) ? "ok" : failureOutcome(page, passwordSelector);
};

/** Reads one listed path with a GET navigation and runs axe on it. Filed under the configured address, never the landed one. */
const readPath = async (
    page: Page,
    guarded: Parameters<typeof loadDocument>[0],
    refusal: { isRefused: boolean },
    origin: string,
    path: string,
    loginPath: string,
    remainingMs: number,
    settleMs: number,
): Promise<LoggedInPage> => {
    const address = `${origin}${path}`;
    const failed = (reason: NotRunReason): LoggedInPage => {
        return { controls: [], page: notScannedPage(address, "logged-in", reason) };
    };

    try {
        // The page may have gone to another host, or a late response may have come from a non-public address, after the load was judged: nothing it showed is used then.
        return await withPageVerdict(
            guarded,
            refusal,
            async (): Promise<LoggedInPage> => {
                const loaded = await loadDocument(guarded, refusal, address, Math.min(NAVIGATION_TIMEOUT_MS, remainingMs - MIN_SCAN_MS));

                if (typeof loaded === "string") {
                    return failed(loaded);
                }

                await page.waitForTimeout(Math.max(0, Math.min(settleMs, remainingMs - MIN_SCAN_MS)));

                // Sent back to the login page: the session is not there, so nothing about the page was read.
                if (new URL(page.url()).pathname === loginPath || (await isShown(page.locator(PASSWORD_FIELD)))) {
                    return failed("error");
                }

                const facts = await page.evaluate(challengeFacts);

                if (
                    isChallengePage({
                        hasMarker: facts.hasMarker,
                        headers: loaded.headers(),
                        status: loaded.status(),
                        textLength: facts.textLength,
                        title: facts.title,
                    })
                ) {
                    return failed("challenge-page");
                }

                const scanned: A11yPage = { ...(await scanPage(page, "logged-in", { timeoutMs: Math.min(MAX_SCAN_MS, remainingMs - 500) })), url: address };

                return { controls: scanned.state === "scanned" ? await pageControls(page) : [], page: scanned };
            },
            failed,
        );
    } catch (error) {
        // Only the kind of failure, never its text.
        if (error instanceof GuardUnavailableError) {
            throw error;
        }

        return failed("error");
    }
};

/** Follows a logout link of the site, if there is one. A failure here changes nothing about what was read. */
const logOut = async (page: Page, origin: string, allowHttp: boolean): Promise<boolean> => {
    try {
        const links = page.locator(LOGOUT_LINK);

        for (let index = 0; index < Math.min(await links.count(), 5); index += 1) {
            const link = links.nth(index);
            // eslint-disable-next-line no-await-in-loop -- the first link on this site that can be followed
            const href = await link.getAttribute("href", { timeout: 1000 });

            if (href !== null && isOnOrigin(new URL(href, page.url()).href, origin, allowHttp)) {
                // eslint-disable-next-line no-await-in-loop -- see above
                await link.click({ timeout: 3000 });
                // eslint-disable-next-line no-await-in-loop -- see above
                await page.waitForLoadState("load", { timeout: 4000 }).catch(() => undefined);

                return true;
            }
        }
    } catch {
        // No logout: the context is closed anyway.
    }

    return false;
};

/** Everything inside one context: the login, the pages, the logout. Never throws for what a site does. */
const run = async (
    origin: string,
    request: LoginRequest,
    dependencies: LoginDependencies,
    register: Register,
    deadline: number,
): Promise<LoggedInScan | undefined> => {
    const browser = await openBrowser(dependencies.source ?? createBrowserSource());

    if (browser === undefined) {
        return undefined;
    }

    register(browser);

    // A context of its own, with nothing stored: no cookies, no storage, no service worker, no download, no recording.
    const context = await browser.newContext({ ...CONTEXT_OPTIONS });

    register(context);

    const publicCheck = createRequestGuard({ allow: dependencies.allow, policy: dependencies.policy, resolve: dependencies.resolve });
    const phase: Phase = { allowHttp: dependencies.allowHttp === true, hasPosted: false, value: "login" };
    // While the password can be on its way (the login page, the submit) nothing but the site's own origin is reached, whatever the request
    // is (a fetch, a beacon, a redirect hop of the POST): the guard alone asks only whether a host is public, and a public host is not the site.
    const check = Object.assign(
        async (url: string): Promise<boolean> => (phase.value === "read" || isOnOrigin(url, origin, phase.allowHttp)) && (await publicCheck(url)),
        {
            isPeerAllowed: publicCheck.isPeerAllowed,
        },
    );
    const { guarded, refusal } = await guardedPage(context, check);
    const { page } = guarded;

    await installRules(context, page, origin, phase);

    const { credentials, paths } = request;
    const loggedIn = await logIn(page, credentials, origin, phase, dependencies, refusal, guarded);
    // A page that was reached through an address that is not public is not used, whatever the login said.
    const outcome = loggedIn === "ok" && (await guarded.peerRefusal()) !== undefined ? "unavailable" : loggedIn;

    if (outcome !== "ok") {
        return { loggedOut: false, outcome, pages: [] };
    }

    const loginPath = new URL(credentials.loginUrl).pathname;
    const pages: LoggedInPage[] = [];

    // A page that was reached through an address that is not public ends the reading: no page after it is loaded in this browser, and the logout link of a page that is not trusted is not clicked.
    let refusedFor: NotRunReason | undefined;

    try {
        for (const path of paths.slice(0, MAX_LOGIN_PAGES)) {
            if (refusedFor !== undefined) {
                pages.push({ controls: [], page: notScannedPage(`${origin}${path}`, "logged-in", refusedFor) });

                continue;
            }

            const remaining = deadline - Date.now() - CLOSE_RESERVE_MS;

            if (remaining < MIN_PAGE_MS) {
                pages.push({ controls: [], page: notScannedPage(`${origin}${path}`, "logged-in", "deadline") });

                continue;
            }

            // eslint-disable-next-line no-await-in-loop -- one page after the other, so the load on the site stays small
            pages.push(await readPath(page, guarded, refusal, origin, path, loginPath, remaining, dependencies.settleMs ?? SETTLE_MS));

            refusedFor = (await guarded.peerRefusal()) ?? refusedFor;
        }
    } finally {
        // Out again, whatever happened to the pages.
        phase.value = "read";
    }

    return { loggedOut: refusedFor === undefined && (await logOut(page, origin, phase.allowHttp)), outcome: "ok", pages };
};

/**
 * Logs in and reads the listed pages. `request.paths` empty only logs in (the "Login testen" button). Never throws for what a site
 * does; any failure is an outcome code, and a missing browser is `undefined`. Throws nothing that names a credential.
 */
const scanLoggedIn = async (origin: string, request: LoginRequest, dependencies: LoginDependencies = {}): Promise<LoggedInScan | undefined> => {
    const { credentials, paths } = request;

    // The service checks this too; the engine does not rely on it: a login page or a path that leaves the origin is never opened.
    const allowHttp = dependencies.allowHttp === true;

    if (
        !isOnOrigin(origin, origin, allowHttp) ||
        !isOnOrigin(credentials.loginUrl, origin, allowHttp) ||
        paths.length > MAX_LOGIN_PAGES ||
        paths.some((path) => !path.startsWith("/") || path.startsWith("//") || !isOnOrigin(`${origin}${path}`, origin, allowHttp))
    ) {
        return { ...SCAN_FAILED, outcome: "unsafe-form" };
    }

    if (isBrowserLinkRefused(dependencies.env ?? process.env)) {
        return SCAN_FAILED;
    }

    const budget = dependencies.budgetMs ?? LOGGED_IN_BUDGET_MS;
    const deadline = Date.now() + budget;

    try {
        const scan = await runWithinDeadline(
            budget,
            async (register) => {
                try {
                    return await run(origin, request, dependencies, register, deadline);
                } catch (error) {
                    // A browser that cannot be guarded is no browser; any other failure is "could not log in", with no text.
                    return error instanceof GuardUnavailableError ? undefined : SCAN_FAILED;
                }
            },
            () => SCAN_FAILED,
        );

        return scan === undefined ? undefined : scrubScan(scan, [credentials.password, credentials.username]);
    } catch {
        return SCAN_FAILED;
    }
};

export type { LoginDependencies };
export { isBrowserLinkRefused, LOGGED_IN_BUDGET_MS, logIn, readPath, scanLoggedIn };
