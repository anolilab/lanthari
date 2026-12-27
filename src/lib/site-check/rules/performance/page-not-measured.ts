import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A page that was selected and could not be measured (the page did not load in time, the browser failed, the time ran out),
 * or a whole run that could not start. Reported as not tested with its reason code, never as a page without findings.
 */

const performancePageNotMeasured: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan): RuleResult[] => [
        ...(scan.notRun === undefined ? [] : [{ state: "not-tested" as const, values: { count: scan.pages.length, reason: scan.notRun, url: "" } }]),
        ...scan.pages.flatMap((page): RuleResult[] =>
            page.state === "not-measured" && scan.notRun === undefined
                ? [{ state: "not-tested", values: { count: 1, reason: page.reason, url: page.url } }]
                : [],
        ),
    ],
    fix: {
        change: {
            de: "Die Seite im Browser öffnen und prüfen, ob sie vollständig lädt. Lädt sie nicht oder sehr langsam, zuerst die Ursache beim Server oder Hosting beheben. Danach die Prüfung wiederholen.",
            en: "Open the page in the browser and check that it loads completely. If it does not load or loads very slowly, first fix the cause on the server or hosting. Then run the check again.",
        },
        location: "process",
        verify: {
            de: "Die Seite lädt im Browser vollständig, und eine neue Prüfung hat ihre Ladezeit gemessen.",
            en: "The page loads completely in the browser, and a new check has measured its load time.",
        },
    },
    group: "performance",
    id: "performance-page-not-measured",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Ladezeit der Seite `{url}` wurde nicht gemessen.",
            recommendation: "Die Prüfung später wiederholen oder die Ladezeit der Seite von Hand messen.",
            title: "Eine Seite wurde nicht auf Ladezeit geprüft",
        },
        en: {
            observation: "The load time of the page `{url}` was not measured.",
            recommendation: "Run the check again later or measure the load time of the page by hand.",
            title: "A page was not measured for load time",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performancePageNotMeasured;
