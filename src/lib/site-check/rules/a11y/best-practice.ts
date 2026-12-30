import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS, bestPracticeRows, resultOf } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A result of an axe rule that is not tied to a WCAG criterion (`heading-order`, `region`, `landmark-one-main` and
 * the like), or of a rule the metadata does not tie to one. Structure advice from axe, never shown as a WCAG failure,
 * so it is a heuristic with the lowest severity. It appears only when the run asked for the best-practice pass.
 */

const a11yBestPractice: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS],
    evaluate: (scan) => bestPracticeRows(scan).map((row) => resultOf(row, "found")),
    fix: {
        change: {
            de: "Die Empfehlung der genannten axe-core-Regel am gemeldeten Element im HTML umsetzen, etwa als Landmark wie `<main>`, als Überschrift oder als Attribut, wie es die Beschreibung der Regel in der Dokumentation von axe-core nennt.",
            en: "Apply the advice of the named axe-core rule to the reported element in the HTML, for example as a landmark such as `<main>`, as a heading or as an attribute, as the description of the rule in the axe-core documentation says.",
        },
        location: "html",
        verify: {
            de: "Das Markup am gemeldeten Selektor entspricht der Beschreibung der Regel in der Dokumentation von axe-core.",
            en: "The markup at the reported selector matches the description of the rule in the axe-core documentation.",
        },
    },
    group: "accessibility",
    id: "a11y-best-practice",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Die Regel `{axeRule}` von axe-core gehört zu den Empfehlungen und nicht zu den Erfolgskriterien der WCAG. Gemeldet werden {nodes} {nodes:Element|Elemente} auf {pages} {pages:Seite|Seiten}, zuerst auf {url} bei {selector}.",
            recommendation: "Die Empfehlung prüfen und umsetzen, wenn sie zur Seite passt. Ein Fehler nach den Erfolgskriterien liegt damit nicht vor.",
            title: "axe-core gibt einen Hinweis zur Struktur der Seite",
        },
        en: {
            observation:
                "The axe-core rule `{axeRule}` is a best practice and not a WCAG success criterion. It reports {nodes} {nodes:element|elements} on {pages} {pages:page|pages}, first on {url} at {selector}.",
            recommendation: "Review the advice and follow it where it fits the page. It is not a failure of a success criterion.",
            title: "axe-core gives a hint about the structure of the page",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yBestPractice;
