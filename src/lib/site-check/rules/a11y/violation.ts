import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { resultOf, SERVICE_BASIS, severityOf, WCAG_BASIS, wcagRows } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * An axe rule that failed on a page, for a rule tied to a WCAG 2.1 criterion at level A or AA. A definite failure of
 * what the rule tests, so it is measured. One finding per axe rule, merged across the pages that were scanned; the
 * severity follows axe's impact for the rule.
 */

const a11yViolation: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS, SERVICE_BASIS],
    evaluate: (scan) => wcagRows(scan, "baseline", "violations").map((row) => resultOf(row, "found", severityOf(row.impact))),
    fix: {
        change: {
            de: "Jedes gemeldete Element im HTML oder CSS nach der Beschreibung der axe-core-Regel anpassen, je nach Regel etwa `alt` an `<img>`, ein `<label>` für ein Feld, `lang` an `<html>`, einen Namen für `<button>` und `<a>` oder ausreichenden Farbkontrast. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Fix every reported element in the HTML or CSS as the description of the axe-core rule says, depending on the rule for example `alt` on `<img>`, a `<label>` for a field, `lang` on `<html>`, a name for `<button>` and `<a>` or enough colour contrast. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<html lang="de">\n<img src="chart.png" alt="Umsatz je Quartal">\n<label for="email">E-Mail</label>\n<input id="email" type="email">',
                language: "html",
                note: {
                    de: "Beispiele: `alt` an `<img>`, ein `<label>` für das Feld, `lang` an `<html>`.",
                    en: "Examples: `alt` on `<img>`, a `<label>` for the field, `lang` on `<html>`.",
                },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Das Markup am gemeldeten Selektor entspricht der Beschreibung der Regel in der Dokumentation von axe-core, und ein Lauf von axe-core, etwa über eine Browser-Erweiterung, meldet dort nichts mehr.",
            en: "The markup at the reported selector matches the description of the rule in the axe-core documentation, and a run of axe-core, for example through a browser extension, reports nothing there any more.",
        },
    },
    group: "accessibility",
    id: "a11y-violation",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Regel `{axeRule}` von axe-core (Erfolgskriterium {criteria}) meldet {nodes} {nodes:betroffenes Element|betroffene Elemente} auf {pages} {pages:Seite|Seiten}, zuerst auf {url} bei {selector}. Der Ausschnitt lautet „{snippet}“.",
            recommendation: "{actionDe}",
            title: "{topicDe} (WCAG {criteria})",
        },
        en: {
            observation:
                "The axe-core rule `{axeRule}` (success criterion {criteria}) reports {nodes} affected {nodes:element|elements} on {pages} {pages:page|pages}, first on {url} at {selector}. The snippet reads “{snippet}”.",
            recommendation: "{actionEn}",
            title: "{topicEn} (WCAG {criteria})",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-fix-violations",
};

export default a11yViolation;
