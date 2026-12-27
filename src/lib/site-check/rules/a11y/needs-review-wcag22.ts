import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS, resultOf, WCAG22_BASIS, wcagRows } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Needs-review results of the second pass, for the criteria that only WCAG 2.2 has. */

const a11yNeedsReviewWcag22: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS, WCAG22_BASIS],
    evaluate: (scan) => wcagRows(scan, "wcag22", "incomplete").map((row) => resultOf(row, "found")),
    fix: {
        change: {
            de: "Die gemeldeten Elemente im Browser von Hand mit der Tastatur und einem Screenreader prüfen und im HTML oder CSS anpassen, wenn sie das Erfolgskriterium aus WCAG 2.2 nicht erfüllen, etwa Größe und Abstand von Klickzielen im CSS.",
            en: "Check the reported elements by hand in the browser with the keyboard and a screen reader, and change the HTML or CSS if they fail the WCAG 2.2 success criterion, for example the size and spacing of click targets in the CSS.",
        },
        location: "html",
        verify: {
            de: "Für jedes gemeldete Element liegt ein notiertes Ergebnis der Prüfung von Hand vor, und die Beschreibung der Regel in der Dokumentation von axe-core trifft zu.",
            en: "Every reported element has a noted result of the manual check, and the description of the rule in the axe-core documentation holds.",
        },
    },
    group: "accessibility",
    id: "a11y-needs-review-wcag22",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Die Regel `{axeRule}` von axe-core (Erfolgskriterium {criteria}, erst in WCAG 2.2 enthalten) konnte bei {nodes} {nodes:Element|Elementen} auf {pages} {pages:Seite|Seiten} nicht entscheiden, zuerst auf {url} bei {selector}. Eine Person muss das ansehen.",
            recommendation: "Die betroffenen Elemente von Hand prüfen und bei einem Fehler anpassen.",
            title: "{topicDe} (WCAG 2.2, {criteria}), von Hand zu prüfen",
        },
        en: {
            observation:
                "The axe-core rule `{axeRule}` (success criterion {criteria}, which only WCAG 2.2 has) could not decide for {nodes} {nodes:element|elements} on {pages} {pages:page|pages}, first on {url} at {selector}. A person has to look at it.",
            recommendation: "Check the affected elements by hand and fix them if they are wrong.",
            title: "{topicEn} (WCAG 2.2, {criteria}), to check by hand",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yNeedsReviewWcag22;
