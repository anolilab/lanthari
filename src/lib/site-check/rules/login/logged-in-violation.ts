import { ruleMetadata } from "@/lib/site-check/a11y/axe-rules";
import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import type { LoggedInScan } from "@/lib/site-check/login/types";
import { resultOf, SERVICE_BASIS, severityOf, WCAG_BASIS, wcagRows } from "@/lib/site-check/rules/a11y/shared";
import a11yViolation from "@/lib/site-check/rules/a11y/violation";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * An axe rule that failed on a page behind the login, for a rule tied to a WCAG criterion at level A or AA (or the criteria only WCAG 2.2
 * has, capped at medium as everywhere). Unlike `a11y-violation`, which merges a rule across the pages into one finding for the site, one
 * finding is made for each page and each rule, and each carries its page: a finding behind the login settles only when that page was
 * read again with a successful login (`inventory.ruleJudged`), never because a later login failed.
 */

const RULES = ruleMetadata();

/** The page alone as a scan, so the shared row builders, which merge over a scan's pages, give one row per rule of this page. */
const scanOf = (page: LoggedInScan["pages"][number]["page"]): AccessibilityScan => {
    return {
        axeVersion: "",
        information: { authorityNamed: undefined, kind: "none", linkable: 0, linkedFrom: 0, truncated: false, url: undefined },
        pages: [page],
        rules: RULES,
    };
};

const a11yLoggedInViolation: RuleDefinition<LoggedInScan> = {
    basis: [WCAG_BASIS, SERVICE_BASIS],
    evaluate: (scan): RuleResult[] => {
        if (scan.outcome !== "ok") {
            return [];
        }

        return scan.pages
            .filter((entry) => entry.page.state === "scanned")
            .flatMap(({ page }) =>
                [
                    ...wcagRows(scanOf(page), "baseline", "violations").map((row) => resultOf(row, "found", severityOf(row.impact))),
                    ...wcagRows(scanOf(page), "wcag22", "violations").map((row) => resultOf(row, "found", severityOf(row.impact, "medium"))),
                ].map((result) => ({ ...result, page: page.url })),
            );
    },
    fix: a11yViolation.fix,
    group: "accessibility",
    id: "a11y-logged-in-violation",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Hinter dem Login: Die Regel `{axeRule}` von axe-core (Erfolgskriterium {criteria}) meldet {nodes} {nodes:betroffenes Element|betroffene Elemente} auf `{url}` bei `{selector}`. Der Ausschnitt lautet `{snippet}`.",
            recommendation: "{actionDe}",
            title: "{topicDe} (WCAG {criteria}), hinter dem Login",
        },
        en: {
            observation:
                "Behind the login: the axe-core rule `{axeRule}` (success criterion {criteria}) reports {nodes} affected {nodes:element|elements} on `{url}` at `{selector}`. The snippet reads `{snippet}`.",
            recommendation: "{actionEn}",
            title: "{topicEn} (WCAG {criteria}), behind the login",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-fix-violations",
};

export default a11yLoggedInViolation;
