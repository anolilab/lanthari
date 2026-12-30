/**
 * Server-only: what an operator sets in the environment to cap the site check. The values are read from `process.env` on
 * every request, not at build time, so nothing here is baked into the bundle. On Netlify a function sees the values that
 * were set when its deploy was made ("To apply updated environment variable values, create a new deploy"), so changing the
 * kill switch or a ceiling in the Netlify UI takes effect with the next deploy, not at once.
 */

/**
 * A whole check opens six browser sessions: four consent states, the accessibility scan and the page speed measurement.
 * These allow about 33 checks a day and 500 a month, for all visitors together.
 */
const DEFAULT_DAILY_SESSIONS = 200;
const DEFAULT_MONTHLY_SESSIONS = 3000;

/**
 * What one visitor may open in one UTC day, whatever the window limits of each step allow (those are 3 checks in 10 minutes,
 * about 18 sessions in a window, and a day has 144 windows). The day's 15 sessions are 2 whole checks (12 sessions) and 3 more steps. Against the default ceilings:
 * one visitor can use at most 15 / 200 = 7.5% of a day (it takes 14 visitors to empty the day) and 15 x 30 / 3000 = 15% of
 * a month. Without this cap one address reached the daily ceiling in about 2.3 hours and every visitor then got
 * `budget_exhausted` until midnight. It is kept in the same store, under a keyed hash of the address, and refuses with
 * `rate_limited`. Raise it together with the ceilings: it should stay a small share of `SITE_CHECK_DAILY_SESSIONS`.
 */
const DEFAULT_VISITOR_DAILY_SESSIONS = 15;

type Environment = Readonly<Record<string, string | undefined>>;

interface Ceilings {
    day: number;
    month: number;
}

const WHOLE_NUMBER = /^\d+$/;

/** A string of digits as a number, or undefined for anything else (a sign, a fraction, an exponent, a number too large to be exact). */
const parseWholeNumber = (text: string): number | undefined => {
    const number = WHOLE_NUMBER.test(text) ? Number(text) : NaN;

    return Number.isSafeInteger(number) ? number : undefined;
};

/** A whole number from the environment; an empty, missing or malformed value gives the default, and 0 is a real ceiling that refuses every step. */
const wholeNumber = (value: string | undefined, fallback: number): number => parseWholeNumber(value?.trim() ?? "") ?? fallback;

/** True only for the exact value `true`: the kill switch refuses every step at once, so nothing but a deliberate value turns it on. */
const isSiteCheckDisabled = (environment: Environment = process.env): boolean => environment.SITE_CHECK_DISABLED === "true";

/** The ceilings of browser sessions per day and per month (UTC). */
const sessionCeilings = (environment: Environment = process.env): Ceilings => {
    return {
        day: wholeNumber(environment.SITE_CHECK_DAILY_SESSIONS, DEFAULT_DAILY_SESSIONS),
        month: wholeNumber(environment.SITE_CHECK_MONTHLY_SESSIONS, DEFAULT_MONTHLY_SESSIONS),
    };
};

/** The sessions one visitor may open per UTC day, over all kinds of step. */
const visitorDailySessions = (environment: Environment = process.env): number =>
    wholeNumber(environment.SITE_CHECK_VISITOR_DAILY_SESSIONS, DEFAULT_VISITOR_DAILY_SESSIONS);

/** A secret from the environment: trimmed, `undefined` when missing or empty. */
const secretOf = (value: string | undefined): string | undefined => {
    const text = value?.trim() ?? "";

    return text === "" ? undefined : text;
};

/** The secret the check tickets are signed with. */
const ticketSecret = (environment: Environment = process.env): string | undefined => secretOf(environment.SITE_CHECK_TICKET_SECRET);

/** The secret key of the Turnstile widget. */
const turnstileSecret = (environment: Environment = process.env): string | undefined => secretOf(environment.CLOUDFLARE_TURNSTILE_SECRET_KEY);

export {
    DEFAULT_DAILY_SESSIONS,
    DEFAULT_MONTHLY_SESSIONS,
    DEFAULT_VISITOR_DAILY_SESSIONS,
    isSiteCheckDisabled,
    sessionCeilings,
    ticketSecret,
    turnstileSecret,
    visitorDailySessions,
};
