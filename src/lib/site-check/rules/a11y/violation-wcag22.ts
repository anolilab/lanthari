import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { resultOf, SERVICE_BASIS, severityOf, WCAG22_BASIS, wcagRows } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A failed axe rule for a criterion that only WCAG 2.2 has, from the second pass. It is its own group because the
 * baseline of this check is WCAG 2.1 AA; the severity never goes above medium for that reason.
 */

const a11yViolationWcag22: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG22_BASIS, SERVICE_BASIS],
    evaluate: (scan) => wcagRows(scan, "wcag22", "violations").map((row) => resultOf(row, "found", severityOf(row.impact, "medium"))),
    fix: {
        change: {
            de: "Jedes gemeldete Element im HTML oder CSS nach der Beschreibung der axe-core-Regel anpassen, etwa bei Klickzielen deren Größe und Abstand im CSS. Das Kriterium gehört zu WCAG 2.2 und liegt über der Grundlage WCAG 2.1 AA. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Fix every reported element in the HTML or CSS as the description of the axe-core rule says, for click targets for example their size and spacing in the CSS. The criterion belongs to WCAG 2.2 and goes beyond the WCAG 2.1 AA baseline. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Das Markup oder CSS am gemeldeten Selektor entspricht der Beschreibung der Regel in der Dokumentation von axe-core, und ein Lauf von axe-core, etwa über eine Browser-Erweiterung, meldet dort nichts mehr.",
            en: "The markup or CSS at the reported selector matches the description of the rule in the axe-core documentation, and a run of axe-core, for example through a browser extension, reports nothing there any more.",
        },
    },
    group: "accessibility",
    id: "a11y-violation-wcag22",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Regel `{axeRule}` von axe-core (Erfolgskriterium {criteria}, erst in WCAG 2.2 enthalten) meldet {nodes} {nodes:betroffenes Element|betroffene Elemente} auf {pages} {pages:Seite|Seiten}, zuerst auf {url} bei {selector}. Der Ausschnitt lautet „{snippet}“.",
            recommendation:
                "Die Beschreibung der Regel `{axeRule}` in der Dokumentation von axe-core lesen und die Elemente anpassen. Die Grundlage dieser Prüfung ist WCAG 2.1 AA, das Kriterium gehört darüber hinaus.",
            title: "{topicDe} (WCAG 2.2, {criteria})",
        },
        en: {
            observation:
                "The axe-core rule `{axeRule}` (success criterion {criteria}, which only WCAG 2.2 has) reports {nodes} affected {nodes:element|elements} on {pages} {pages:page|pages}, first on {url} at {selector}. The snippet reads “{snippet}”.",
            recommendation:
                "Read the description of the rule `{axeRule}` in the axe-core documentation and fix the elements. The baseline of this check is WCAG 2.1 AA, so this criterion goes beyond it.",
            title: "{topicEn} (WCAG 2.2, {criteria})",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-fix-violations",
};

export default a11yViolationWcag22;
