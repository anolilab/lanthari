import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A page that was selected and could not be scanned (the browser failed, the page went away, the time ran out), or a
 * whole run that could not start. Reported as not tested with its reason code, never as a page without findings. A
 * document such as a PDF is never loaded as a page; it has its own rule.
 */

const a11yPageNotScanned: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS],
    evaluate: (scan): RuleResult[] => [
        ...(scan.notRun === undefined ? [] : [{ state: "not-tested" as const, values: { count: scan.pages.length, reason: scan.notRun, url: "" } }]),
        ...scan.pages
            .filter((page) => page.state === "not-scanned" && page.role !== "document")
            .map((page): RuleResult => {
                return { state: "not-tested", values: { count: 1, reason: page.reason ?? "page-not-read", url: page.url } };
            }),
    ],
    fix: {
        change: {
            de: "Die Seite im Browser öffnen und von Hand mit der Tastatur und einem Screenreader prüfen. Lässt sie sich nicht laden, zuerst die Ursache beim Server oder Hosting beheben.",
            en: "Open the page in the browser and check it by hand with the keyboard and a screen reader. If it does not load, first fix the cause on the server or hosting.",
        },
        location: "process",
        verify: {
            de: "Die Seite lädt im Browser vollständig, und das Ergebnis der Prüfung von Hand ist notiert.",
            en: "The page loads completely in the browser, and the result of the manual check is on record.",
        },
    },
    group: "accessibility",
    id: "a11y-page-not-scanned",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Seite `{url}` wurde im Browser nicht geprüft.",
            recommendation: "Die Prüfung später wiederholen oder die Seite von Hand prüfen.",
            title: "Eine Seite wurde nicht auf Barrierefreiheit geprüft",
        },
        en: {
            observation: "The page `{url}` was not scanned in the browser.",
            recommendation: "Run the check again later or check the page by hand.",
            title: "A page was not scanned for accessibility",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yPageNotScanned;
