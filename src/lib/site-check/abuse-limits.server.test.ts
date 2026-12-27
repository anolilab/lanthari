import { describe, expect, it } from "vitest";

import {
    DEFAULT_DAILY_SESSIONS,
    DEFAULT_MONTHLY_SESSIONS,
    DEFAULT_VISITOR_DAILY_SESSIONS,
    isSiteCheckDisabled,
    sessionCeilings,
    ticketSecret,
    turnstileSecret,
    visitorDailySessions,
} from "@/lib/site-check/abuse-limits.server";

describe("the kill switch", () => {
    it("is on only for the exact value true", () => {
        expect(isSiteCheckDisabled({ SITE_CHECK_DISABLED: "true" })).toBe(true);

        for (const value of [undefined, "", "false", "TRUE", "1", " true", "yes"]) {
            expect(isSiteCheckDisabled({ SITE_CHECK_DISABLED: value })).toBe(false);
        }
    });

    it("is read from the environment each time it is asked", () => {
        const environment: Record<string, string | undefined> = {};

        expect(isSiteCheckDisabled(environment)).toBe(false);

        environment.SITE_CHECK_DISABLED = "true";

        expect(isSiteCheckDisabled(environment)).toBe(true);
    });
});

describe("the ceilings of browser sessions", () => {
    it("falls back to the documented defaults when nothing is set", () => {
        expect(sessionCeilings({})).toStrictEqual({ day: DEFAULT_DAILY_SESSIONS, month: DEFAULT_MONTHLY_SESSIONS });
        expect(DEFAULT_DAILY_SESSIONS).toBe(200);
        expect(DEFAULT_MONTHLY_SESSIONS).toBe(3000);
    });

    it("reads whole numbers, and takes 0 as a real ceiling", () => {
        expect(sessionCeilings({ SITE_CHECK_DAILY_SESSIONS: "50", SITE_CHECK_MONTHLY_SESSIONS: " 900 " })).toStrictEqual({ day: 50, month: 900 });
        expect(sessionCeilings({ SITE_CHECK_DAILY_SESSIONS: "0", SITE_CHECK_MONTHLY_SESSIONS: "0" })).toStrictEqual({ day: 0, month: 0 });
    });

    it("takes the default for an empty or malformed value, never a number that was not meant", () => {
        for (const value of ["", "abc", "-5", "1.5", "1e3", "NaN"]) {
            expect(sessionCeilings({ SITE_CHECK_DAILY_SESSIONS: value, SITE_CHECK_MONTHLY_SESSIONS: value })).toStrictEqual({
                day: DEFAULT_DAILY_SESSIONS,
                month: DEFAULT_MONTHLY_SESSIONS,
            });
        }
    });
});

describe("the sessions one visitor may open in a day", () => {
    it("defaults to 3 whole checks, a small share of the default ceilings", () => {
        expect(visitorDailySessions({})).toBe(DEFAULT_VISITOR_DAILY_SESSIONS);
        expect(DEFAULT_VISITOR_DAILY_SESSIONS).toBe(15);
        // A whole check is 5 sessions. One visitor must not be able to empty the day for the rest.
        expect(DEFAULT_VISITOR_DAILY_SESSIONS / DEFAULT_DAILY_SESSIONS).toBeLessThanOrEqual(0.1);
        expect((DEFAULT_VISITOR_DAILY_SESSIONS * 30) / DEFAULT_MONTHLY_SESSIONS).toBeLessThanOrEqual(0.2);
    });

    it("reads whole numbers, takes 0 as a real cap, and takes the default for an empty or malformed value", () => {
        expect(visitorDailySessions({ SITE_CHECK_VISITOR_DAILY_SESSIONS: " 25 " })).toBe(25);
        expect(visitorDailySessions({ SITE_CHECK_VISITOR_DAILY_SESSIONS: "0" })).toBe(0);

        for (const value of ["", "abc", "-5", "1.5", "1e3"]) {
            expect(visitorDailySessions({ SITE_CHECK_VISITOR_DAILY_SESSIONS: value })).toBe(DEFAULT_VISITOR_DAILY_SESSIONS);
        }
    });
});

describe("the secrets", () => {
    it("are trimmed, and undefined when missing or empty", () => {
        expect(ticketSecret({ SITE_CHECK_TICKET_SECRET: "  abc  " })).toBe("abc");
        expect(turnstileSecret({ CLOUDFLARE_TURNSTILE_SECRET_KEY: " key " })).toBe("key");

        for (const value of [undefined, "", " ".repeat(3)]) {
            expect(ticketSecret({ SITE_CHECK_TICKET_SECRET: value })).toBeUndefined();
            expect(turnstileSecret({ CLOUDFLARE_TURNSTILE_SECRET_KEY: value })).toBeUndefined();
        }
    });

    it("are read from their own variable", () => {
        expect(ticketSecret({ CLOUDFLARE_TURNSTILE_SECRET_KEY: "t" })).toBeUndefined();
        expect(turnstileSecret({ SITE_CHECK_TICKET_SECRET: "s" })).toBeUndefined();
    });
});
