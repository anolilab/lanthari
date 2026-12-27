import type { LoggedInScan } from "@/lib/site-check/login/types";
import { AXE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Positive observation and coverage: which pages behind the login were read in this check. It says what was read, not that the area is
 * accessible. The report's coverage text and the service's "hinter dem Login" mark read it.
 */

const a11yLoggedInRead: RuleDefinition<LoggedInScan> = {
    basis: [AXE_BASIS],
    evaluate: (scan): RuleResult[] => {
        const read = scan.outcome === "ok" ? scan.pages.filter((entry) => entry.page.state === "scanned") : [];

        return read.length === 0
            ? []
            : [{ state: "ok", values: { count: read.length, pages: read.map((entry) => entry.page.url).join(", "), url: read[0]?.page.url ?? "" } }];
    },
    group: "accessibility",
    id: "a11y-logged-in-read",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Hinter dem Login wurden {count} {count:Seite|Seiten} mit einem Testkonto gelesen und auf Barrierefreiheit geprüft: `{pages}`. Alles Weitere hinter dem Login wurde nicht gelesen.",
            recommendation: "Nichts zu tun.",
            title: "Seiten hinter dem Login wurden geprüft",
        },
        en: {
            observation:
                "Behind the login, {count} {count:page|pages} were read with a test account and checked for accessibility: `{pages}`. Nothing else behind the login was read.",
            recommendation: "Nothing to do.",
            title: "Pages behind the login were checked",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "a11y-review-manually",
};

export default a11yLoggedInRead;
