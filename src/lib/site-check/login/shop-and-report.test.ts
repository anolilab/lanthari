/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { emptyPass, notScannedPage } from "@/lib/site-check/a11y/page";
import type { LoggedInScan } from "@/lib/site-check/login/types";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import loginRules from "@/lib/site-check/rules/login/registry";
import { shop } from "@/lib/site-check/rules/shop/fixtures";
import shopRules from "@/lib/site-check/rules/shop/registry";
import { siteCheckRules } from "@/lib/site-check/run.server";
import type { Finding } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * The rules that say "an area behind a login is not read" when a login is stored: they read the pages behind it, and never call the
 * area missing when the login did not work. And the words the report uses for a login that could not be made.
 */

const ORIGIN = "https://example.test";
const CANCEL = "shop-cancellation-button-missing";
const WITHDRAWAL = "shop-withdrawal-function-missing";

const readPage = (controls: string[]): LoggedInScan["pages"][number] => {
    return { controls, page: { ...notScannedPage(`${ORIGIN}/konto`, "logged-in"), baseline: emptyPass(), state: "scanned", wcag22: emptyPass() } };
};

const ruleOf = (findings: Finding[], id: string): Finding | undefined => findings.find((finding) => finding.ruleId === id);

/** A shop whose public pages have neither the cancellation button nor the withdrawal function. */
const bare = () => shop({ cancelLink: false, checkout: "none", functionLink: false, withdrawal: false, withdrawalLink: false });

describe("the cancellation and withdrawal rules with a stored login", () => {
    it("say as before that an area behind a login is not read, when the site has no login", () => {
        const found = ruleOf(runRules(shopRules, bare()), CANCEL);

        expect(found?.values["scopeDe"]).toBe("Ein Bereich hinter einem Login wird nicht gelesen.");
        expect(found?.values["scopeEn"]).toBe("An area behind a login is not read.");
    });

    it("find the button behind the login: no finding", () => {
        const login: LoggedInScan = { loggedOut: true, outcome: "ok", pages: [readPage(["Verträge hier kündigen", "Vertrag widerrufen"])] };
        const findings = runRules(shopRules, { ...bare(), login });

        expect(ruleOf(findings, CANCEL)).toBeUndefined();
        expect(ruleOf(findings, WITHDRAWAL)).toBeUndefined();
    });

    it("report the button missing after a login that read pages, and say which part was read", () => {
        const login: LoggedInScan = { loggedOut: true, outcome: "ok", pages: [readPage(["Bestellungen"])] };
        const found = ruleOf(runRules(shopRules, { ...bare(), login }), CANCEL);

        expect(found?.state).toBe("not-found-by-text-search");
        expect(found?.values["scopeDe"]).toBe("Zusätzlich wurden 1 Seite hinter dem Login gelesen, mehr nicht.");
    });

    it("say nothing about the button after a login that did not work, so a finding from a login that did is not replaced by a new one", () => {
        for (const login of [
            { loggedOut: false, outcome: "wrong-credentials", pages: [] },
            { loggedOut: false, outcome: "captcha", pages: [] },
            { loggedOut: false, outcome: "unavailable", pages: [], skipped: "paused" },
        ] as LoggedInScan[]) {
            const findings = runRules(shopRules, { ...bare(), login });

            expect(ruleOf(findings, CANCEL)).toMatchObject({ state: "not-tested" });
            expect(ruleOf(findings, WITHDRAWAL)).toMatchObject({ state: "not-tested" });
        }
    });

    it("never read the controls of a login that failed", () => {
        const login: LoggedInScan = { loggedOut: false, outcome: "wrong-credentials", pages: [readPage(["Verträge hier kündigen"])] };

        expect(ruleOf(runRules(shopRules, { ...bare(), login }), CANCEL)).toMatchObject({ state: "not-tested" });
    });
});

describe("the words of the report for a login that could not be made", () => {
    const reportOf = (login: LoggedInScan, locale: "de" | "en") => {
        const findings = runRules(loginRules, login);

        return toJsonReport(
            buildReport(findings, {
                locale,
                pages: { known: 1, notReached: 0, read: 1, sections: 1 },
                pagesChecked: 1,
                rules: siteCheckRules,
                scannedOn: "2026-12-06",
                site: "example.test",
            }),
        );
    };

    it("says 'Anmeldung fehlgeschlagen' for a wrong password and 'Captcha' for a captcha, with the code", () => {
        const wrong = reportOf({ loggedOut: false, outcome: "wrong-credentials", pages: [] }, "de");
        const captcha = reportOf({ loggedOut: false, outcome: "captcha", pages: [] }, "de");

        expect(wrong.notTested).toHaveLength(1);
        expect(wrong.notTested[0]).toMatchObject({ reasonCode: "login-failed" });
        expect(wrong.notTested[0]?.reason).toContain("Anmeldung fehlgeschlagen");
        expect(captcha.notTested[0]).toMatchObject({ reasonCode: "login-captcha" });
        expect(captcha.notTested[0]?.reason).toContain("Captcha");
    });

    it("has English words too, and a text for every login code", () => {
        expect(reportOf({ loggedOut: false, outcome: "wrong-credentials", pages: [] }, "en").notTested[0]?.reason).toContain("Login failed");

        for (const outcome of ["captcha", "form-not-found", "success-check-failed", "two-factor", "unavailable", "unsafe-form", "wrong-credentials"] as const) {
            const text = reportOf({ loggedOut: false, outcome, pages: [] }, "de").notTested[0]?.reason ?? "";

            expect(text.length, outcome).toBeGreaterThan(20);
            expect(text, outcome).not.toContain("login-");
        }
    });
});
