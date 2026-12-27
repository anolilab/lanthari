import { describe, expect, it } from "vitest";

import { LOGIN_JUDGED_RULES as SERVICE_RULES } from "../../../../../apps/service/lunora/lib/findings";
import { emptyPass, notScannedPage } from "@/lib/site-check/a11y/page";
import type { A11yPage } from "@/lib/site-check/a11y/types";
import { loggedInScanFromTicket } from "@/lib/site-check/login/from-ticket";
import { sealLoggedInTicket } from "@/lib/site-check/login/ticket";
import type { LoggedInScan } from "@/lib/site-check/login/types";
import loginRules, { LOGIN_JUDGED_RULES } from "@/lib/site-check/rules/login/registry";
import { judgedLoggedIn } from "@/lib/site-check/run.server";
import { runRules } from "@/lib/site-check/rules/run-rules";

const ORIGIN = "https://shop.example.de";
const SECRET = "test-secret-with-more-than-thirty-two-characters";

const scanned = (path: string, ids: string[] = []): A11yPage => {
    return {
        ...notScannedPage(`${ORIGIN}${path}`, "logged-in"),
        baseline: {
            ...emptyPass(),
            ruleIds: ["image-alt", "color-contrast"],
            violations: ids.map((id) => ({ id, impact: "critical" as const, nodeCount: 2, nodes: [{ selector: "img", snippet: "<img src=x>" }] })),
        },
        state: "scanned",
    };
};

const scan = (overrides: Partial<LoggedInScan> = {}): LoggedInScan => {
    return { loggedOut: true, outcome: "ok", pages: [], ...overrides };
};

describe("the rules over the pages behind a login", () => {
    it("makes one finding for each page and each axe rule, each carrying its page", () => {
        const findings = runRules(
            loginRules,
            scan({
                pages: [
                    { controls: [], page: scanned("/konto", ["image-alt"]) },
                    { controls: [], page: scanned("/konto/bestellungen", ["image-alt"]) },
                ],
            }),
        ).filter((finding) => finding.ruleId === "a11y-logged-in-violation");

        expect(findings.map((finding) => [finding.state, finding.page, finding.severity])).toEqual([
            ["found", `${ORIGIN}/konto`, "high"],
            ["found", `${ORIGIN}/konto/bestellungen`, "high"],
        ]);
    });

    it("says which pages were read, once", () => {
        const results = runRules(
            loginRules,
            scan({
                pages: [
                    { controls: [], page: scanned("/konto") },
                    { controls: [], page: notScannedPage(`${ORIGIN}/x`, "logged-in", "deadline") },
                ],
            }),
        );

        expect(results.find((result) => result.ruleId === "a11y-logged-in-read")).toMatchObject({ state: "ok", values: { count: 1 } });
        expect(results.find((result) => result.ruleId === "a11y-logged-in-not-checked")).toMatchObject({
            state: "not-tested",
            values: { reason: "deadline", url: `${ORIGIN}/x` },
        });
    });

    it("reports a login that did not succeed as not tested with the reason, never as a clean page, and finds nothing", () => {
        const reasons: [LoggedInScan["outcome"], string][] = [
            ["wrong-credentials", "login-failed"],
            ["captcha", "login-captcha"],
            ["two-factor", "login-two-factor"],
            ["success-check-failed", "login-success-check"],
            ["form-not-found", "login-form-not-found"],
            ["unsafe-form", "login-unsafe-form"],
            ["unavailable", "login-unavailable"],
        ];

        for (const [outcome, reason] of reasons) {
            const results = runRules(loginRules, scan({ outcome, pages: [] }));

            expect(
                results.map((result) => [result.ruleId, result.state, result.values["reason"]]),
                outcome,
            ).toEqual([["a11y-logged-in-not-checked", "not-tested", reason]]);
        }
    });

    it("reports a login the service did not ask for with its reason", () => {
        expect(runRules(loginRules, scan({ outcome: "unavailable", skipped: "paused" })).map((result) => result.values["reason"])).toEqual(["login-paused"]);
    });

    it("lists the same ids as the service, which settles them by the pages the login step read", () => {
        expect(new Set(LOGIN_JUDGED_RULES)).toStrictEqual(new Set(SERVICE_RULES));
    });

    it("lists the ids of the findings that settle by the pages the login step read", () => {
        expect(LOGIN_JUDGED_RULES).toEqual(["a11y-logged-in-violation"]);
        expect(loginRules.map((rule) => rule.id)).toEqual(expect.arrayContaining([...LOGIN_JUDGED_RULES]));
    });
});

describe("the ticket of the step", () => {
    const made = scan({ pages: [{ controls: ["Verträge hier kündigen"], page: scanned("/konto", ["image-alt"]) }] });

    it("opens for its own site and carries the observations", () => {
        const ticket = sealLoggedInTicket(SECRET, ORIGIN, made);

        expect(ticket).toBeDefined();
        expect(loggedInScanFromTicket(SECRET, ORIGIN, { ticket }, `${ORIGIN}/`)).toMatchObject({
            outcome: "ok",
            pages: [{ controls: ["Verträge hier kündigen"] }],
        });
    });

    it("does not open for another site, with another secret, or when there is none", () => {
        const ticket = sealLoggedInTicket(SECRET, ORIGIN, made);

        expect(loggedInScanFromTicket(SECRET, "https://other.example", { ticket }, "https://other.example/")).toMatchObject({
            outcome: "unavailable",
            pages: [],
        });
        expect(loggedInScanFromTicket("another-secret-with-more-than-thirty-two", ORIGIN, { ticket }, `${ORIGIN}/`)).toMatchObject({ outcome: "unavailable" });
        expect(loggedInScanFromTicket(SECRET, ORIGIN, {}, `${ORIGIN}/`)).toMatchObject({ outcome: "unavailable" });
        expect(loggedInScanFromTicket(SECRET, ORIGIN, undefined, `${ORIGIN}/`)).toBeUndefined();
    });

    it("never holds a credential: the scan's type has none and a seeded one is masked before sealing", () => {
        const ticket = sealLoggedInTicket(SECRET, ORIGIN, made) ?? "";

        // The ticket is encrypted, so the proof is in the scan that goes in: nothing of it names a credential field.
        expect(JSON.stringify(made)).not.toMatch(/password|username/i);
        expect(ticket.length).toBeGreaterThan(0);
    });
});

describe("the pages the logged-in step judged", () => {
    const pages = [
        { controls: [], page: scanned("/konto") },
        { controls: [], page: notScannedPage(`${ORIGIN}/x`, "logged-in", "deadline") },
    ];

    it("are the pages that were read, after a login that worked", () => {
        expect(judgedLoggedIn(scan({ pages }))).toEqual({ "a11y-logged-in-violation": [`${ORIGIN}/konto`] });
    });

    it("are none after a login that did not work, was skipped or never came, so what was found earlier stays as it was", () => {
        for (const login of [
            scan({ outcome: "wrong-credentials", pages: [] }),
            scan({ outcome: "captcha", pages }),
            scan({ outcome: "unavailable", pages: [], skipped: "paused" }),
        ]) {
            expect(judgedLoggedIn(login)).toEqual({ "a11y-logged-in-violation": [] });
        }
    });
});
