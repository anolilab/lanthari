import type { LoggedInScan, LoginOutcome, LoginSkip } from "@/lib/site-check/login/types";
import { AXE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The area behind the login could not be read, or a page of it was not: reported as not tested with the reason, never as a clean page.
 * The reason codes are `login-*` (the service settles by them: a finding of the logged-in pages stays as it was when one is here).
 */

const OUTCOME_REASON: Record<Exclude<LoginOutcome, "ok">, string> = {
    captcha: "login-captcha",
    "form-not-found": "login-form-not-found",
    "success-check-failed": "login-success-check",
    "two-factor": "login-two-factor",
    unavailable: "login-unavailable",
    "unsafe-form": "login-unsafe-form",
    "wrong-credentials": "login-failed",
};

const SKIP_REASON: Record<LoginSkip, string> = { paused: "login-paused", unreadable: "login-unreadable", "unsafe-link": "login-unsafe-link" };

const a11yLoggedInNotChecked: RuleDefinition<LoggedInScan> = {
    basis: [AXE_BASIS],
    evaluate: (scan): RuleResult[] => {
        if (scan.skipped !== undefined) {
            return [{ state: "not-tested", values: { count: 0, reason: SKIP_REASON[scan.skipped], url: "" } }];
        }

        if (scan.outcome !== "ok") {
            return [{ state: "not-tested", values: { count: 0, reason: OUTCOME_REASON[scan.outcome], url: "" } }];
        }

        return scan.pages
            .filter((entry) => entry.page.state === "not-scanned")
            .map((entry): RuleResult => {
                return { state: "not-tested", values: { count: 1, reason: entry.page.reason ?? "page-not-read", url: entry.page.url } };
            });
    },
    fix: {
        change: {
            de: "Die Zugangsdaten des Testkontos in den Einstellungen der Website prüfen und mit „Login testen“ ausprobieren. Verlangt die Anmeldeseite ein Captcha oder einen zweiten Faktor, ein Testkonto ohne beides einrichten.",
            en: "Check the test account's login details in the site's settings and try them with “Login testen”. If the login page asks for a captcha or a second factor, set up a test account without either.",
        },
        location: "process",
        verify: {
            de: "„Login testen“ meldet, dass die Anmeldung geklappt hat.",
            en: "“Login testen” reports that the login worked.",
        },
    },
    group: "accessibility",
    id: "a11y-logged-in-not-checked",
    kind: "measured",
    messages: {
        de: {
            observation: "Der Bereich hinter dem Login wurde nicht geprüft.",
            recommendation: "Die Zugangsdaten des Testkontos prüfen und die Prüfung wiederholen.",
            title: "Der Bereich hinter dem Login wurde nicht geprüft",
        },
        en: {
            observation: "The area behind the login was not checked.",
            recommendation: "Check the test account's login details and run the check again.",
            title: "The area behind the login was not checked",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export { OUTCOME_REASON, SKIP_REASON };
export default a11yLoggedInNotChecked;
