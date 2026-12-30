import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import cookieRules from "@/lib/site-check/rules/cookies/registry";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";
import type { CapturedCookie, ConsentCapture, PageSnapshot, StateCapture } from "@/lib/site-check/snapshot";

const SECURE = "technical-cookie-secure-missing";
const SECURE_ALL = "technical-cookie-secure-all";
const SAME_SITE = "technical-cookie-samesite-none-insecure";
const HTTP_ONLY = "technical-cookie-session-httponly";

const cookie = (name: string, overrides: Partial<CapturedCookie> = {}): CapturedCookie => {
    return {
        belongsToConsentTool: false,
        domain: "example.test",
        httpOnly: false,
        name,
        party: "first",
        phase: "first-load",
        secure: true,
        value: "secret-value",
        ...overrides,
    };
};

const site = (none: Partial<PageSnapshot>, accept: StateCapture = captured("accept")): ConsentCapture => {
    const capture = makeCapture();

    return { ...capture, states: { ...capture.states, accept, none: captured("none", [makeSnapshot(none)]) } };
};

const judge = (capture: ConsentCapture) => runRules(cookieRules, capture).map(({ ruleId, severity, state, values }) => [ruleId, state, severity, values]);

const namesOf = (ruleId: string, setCookie: string[], more: Partial<PageSnapshot> = {}) =>
    runRules(cookieRules, site({ setCookie, ...more }))
        .filter((finding) => finding.ruleId === ruleId)
        .map((finding) => finding.values.name);

describe("cookie attribute rules", () => {
    it("say nothing about a site without cookies", () => {
        expect(judge(site({}))).toStrictEqual([]);
    });

    it("never let a cookie's value out", () => {
        const capture = site({ cookies: [cookie("a", { secure: false })], setCookie: ["sid=secret-value", "w=secret-value; SameSite=None"] });

        expect(runRules(cookieRules, capture)).toHaveLength(3);
        expect(JSON.stringify(runRules(cookieRules, capture))).not.toContain("secret-value");
    });

    it("have complete texts", () => {
        const values = { [HTTP_ONLY]: { name: "sid" }, [SAME_SITE]: { name: "w" }, [SECURE]: { count: 2, name: "a" }, [SECURE_ALL]: { count: 2 } };

        for (const rule of cookieRules) {
            expect(catalogProblems(rule, [values[rule.id as keyof typeof values]]), rule.id).toStrictEqual([]);
        }
    });
});

describe("cookies without Secure", () => {
    it("are one low finding for the site, whatever their number, once per cookie over the states", () => {
        const accept = captured("accept", [makeSnapshot({ cookies: [cookie("a", { secure: false }), cookie("_stats", { secure: false }), cookie("fine")] })]);

        expect(judge(site({ cookies: [cookie("a", { secure: false })] }, accept))).toStrictEqual([[SECURE, "found", "low", { count: 2, name: "a" }]]);
    });

    it("are medium when the server sets one that looks like a session, which is then the one named", () => {
        const cookies = [cookie("a", { secure: false }), cookie("PHPSESSID", { httpOnly: true, secure: false })];

        expect(judge(site({ cookies, setCookie: ["PHPSESSID=abc; path=/; HttpOnly"] }))).toStrictEqual([
            [SECURE, "found", "medium", { count: 2, name: "PHPSESSID" }],
        ]);
        // The same name written by a script stays low.
        expect(judge(site({ cookies }))).toStrictEqual([[SECURE, "found", "low", { count: 2, name: "a" }]]);
    });

    it("are not reported for another site's cookies nor on a site without https", () => {
        expect(judge(site({ cookies: [cookie("t", { domain: ".other.test", party: "third", secure: false })] }))).toStrictEqual([]);
        expect(judge(site({ cookies: [cookie("a", { secure: false })], url: "http://example.test/" }))).toStrictEqual([]);
    });

    it("are praised when there are none", () => {
        expect(judge(site({ cookies: [cookie("a"), cookie("b")] }))).toStrictEqual([[SECURE_ALL, "ok", "ok", { count: 2 }]]);
    });
});

describe("SameSite=None without Secure", () => {
    it("is read from the response, as the browser holds no such cookie", () => {
        expect(namesOf(SAME_SITE, ["widget=1; Path=/; samesite=none"])).toStrictEqual(["widget"]);
        expect(namesOf(SAME_SITE, ["widget=1; SameSite=None"], { url: "http://example.test/" })).toStrictEqual(["widget"]);
    });

    it("is not reported with Secure, with another value, or when the browser holds a cookie of that name", () => {
        expect(namesOf(SAME_SITE, ["a=1; SameSite=None; Secure", "b=1; SameSite=Lax", "c=1"])).toStrictEqual([]);
        expect(namesOf(SAME_SITE, ["a=1; SameSite=None", "a=1; SameSite=None; Secure"], { cookies: [cookie("a")] })).toStrictEqual([]);
    });

    it("is not reported for a line that deletes the cookie", () => {
        const headers = { date: "Fri, 25 Dec 2026 10:00:00 GMT" };
        const lines = ["a=; SameSite=None", "b=x; Max-Age=0; SameSite=None", "c=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=None"];

        expect(namesOf(SAME_SITE, lines)).toStrictEqual([]);
        expect(namesOf(SAME_SITE, ["d=x; Expires=Thu, 25 Dec 2025 10:00:00 GMT; SameSite=None"], { headers })).toStrictEqual([]);
        expect(namesOf(SAME_SITE, ["e=x; Expires=Sat, 25 Dec 2027 10:00:00 GMT; SameSite=None"], { headers })).toStrictEqual(["e"]);
        // Max-Age wins over Expires, as in a browser.
        expect(namesOf(SAME_SITE, ["f=x; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=None"], { headers })).toStrictEqual(["f"]);
    });

    it("survives broken lines and names at most ten cookies", () => {
        expect(namesOf(SAME_SITE, ["", ";", "=x; SameSite=None", "novalue; SameSite=None"])).toStrictEqual([]);
        expect(
            namesOf(
                SAME_SITE,
                Array.from({ length: 50 }, (_, index) => `c${String(index)}=1; SameSite=None`),
            ),
        ).toHaveLength(10);
    });
});

describe("a session cookie without HttpOnly", () => {
    it("recognises the usual spellings by whole words and compound endings", () => {
        const names = ["sessionid", "connect.sid", "app_sess", "ASP.NET_SessionId", "JSESSIONID", "authToken", "auth", "user-login", "jwt", "PHPSESSID"];

        expect(
            namesOf(
                HTTP_ONLY,
                names.map((name) => `${name}=1`),
            ),
        ).toStrictEqual(names);
    });

    it("leaves out other names, anti-forgery tokens, HttpOnly and the consent tool's cookies", () => {
        const names = ["author", "tokenizer_off", "sidebar", "residence", "cart", "csrf_token", "XSRF-TOKEN", "didomi_token"];

        expect(namesOf(HTTP_ONLY, [...names.map((name) => `${name}=1`), "session=1; httponly"])).toStrictEqual([]);
    });

    it("leaves out a cookie a script wrote, which can never have the attribute", () => {
        expect(namesOf(HTTP_ONLY, [], { cookies: [cookie("_hjSession_1"), cookie("__stripe_sid")] })).toStrictEqual([]);
    });
});

describe("a capture that is missing a state", () => {
    it("is not tested without the state before any click", () => {
        const capture = makeCapture();

        expect(
            judge({ ...capture, states: { ...capture.states, none: { reason: "timeout", state: "none", status: "not-tested" } } }).map(([id, state]) => [
                id,
                state,
            ]),
        ).toStrictEqual([SECURE, SAME_SITE, HTTP_ONLY].map((id) => [id, "not-tested"]));
    });

    it("reports what it found and says it was not tested in full when the state after accepting failed", () => {
        const accept: StateCapture = { reason: "timeout", state: "accept", status: "not-tested" };
        const states = judge(site({ cookies: [cookie("a", { secure: false })] }, accept)).map(([id, state]) => [id, state]);

        expect(states).toStrictEqual([
            [SECURE, "found"],
            [SECURE, "not-tested"],
            [SAME_SITE, "not-tested"],
            [HTTP_ONLY, "not-tested"],
        ]);
        expect(judge(site({ cookies: [cookie("a")] }, accept)).some(([id]) => id === SECURE_ALL)).toBe(false);
    });

    it("is complete on a site with nothing to accept", () => {
        for (const reason of ["banner-not-recognised", "button-missing"] as const) {
            expect(judge(site({ cookies: [cookie("a")] }, { reason, state: "accept", status: "not-tested" }))).toStrictEqual([
                [SECURE_ALL, "ok", "ok", { count: 1 }],
            ]);
        }
    });
});
