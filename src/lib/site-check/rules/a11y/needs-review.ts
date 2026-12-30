import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS, resultOf, WCAG_BASIS, wcagRows } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * An axe result in the class "incomplete" (axe calls it needs review): the rule could not decide, so a person has to
 * look. A suggestion, never a verdict, so it is a heuristic. One finding per axe rule, merged across pages.
 */

const a11yNeedsReview: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS, WCAG_BASIS],
    evaluate: (scan) => wcagRows(scan, "baseline", "incomplete").map((row) => resultOf(row, "found")),
    fix: {
        change: {
            de: "Die gemeldeten Elemente im Browser von Hand mit der Tastatur und einem Screenreader prüfen und im HTML oder CSS anpassen, wenn sie das Erfolgskriterium nicht erfüllen, etwa `alt` an `<img>`, ein `<label>` für ein Feld oder ausreichenden Farbkontrast.",
            en: "Check the reported elements by hand in the browser with the keyboard and a screen reader, and change the HTML or CSS if they fail the success criterion, for example `alt` on `<img>`, a `<label>` for a field or enough colour contrast.",
        },
        location: "html",
        verify: {
            de: "Für jedes gemeldete Element liegt ein notiertes Ergebnis der Prüfung von Hand vor, und die Beschreibung der Regel in der Dokumentation von axe-core trifft zu.",
            en: "Every reported element has a noted result of the manual check, and the description of the rule in the axe-core documentation holds.",
        },
    },
    group: "accessibility",
    id: "a11y-needs-review",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Die Regel `{axeRule}` von axe-core (Erfolgskriterium {criteria}) konnte bei {nodes} {nodes:Element|Elementen} auf {pages} {pages:Seite|Seiten} nicht entscheiden, zuerst auf {url} bei {selector}. Eine Person muss das ansehen.",
            recommendation: "Die betroffenen Elemente von Hand prüfen und bei einem Fehler anpassen.",
            title: "{topicDe} (WCAG {criteria}), von Hand zu prüfen",
        },
        en: {
            observation:
                "The axe-core rule `{axeRule}` (success criterion {criteria}) could not decide for {nodes} {nodes:element|elements} on {pages} {pages:page|pages}, first on {url} at {selector}. A person has to look at it.",
            recommendation: "Check the affected elements by hand and fix them if they are wrong.",
            title: "{topicEn} (WCAG {criteria}), to check by hand",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yNeedsReview;
