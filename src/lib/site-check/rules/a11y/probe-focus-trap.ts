import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { doneOn, found } from "@/lib/site-check/rules/a11y/probe-shared";
import { SERVICE_BASIS, WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * 2.1.2: a trap. A page where Tab no longer moves focus on, or leads in a circle outside a dialog. One result for each page that shows it. The focus probe presses Tab from the top of the page, up to 60 times
 * (`a11y/probes.server.ts`); a person confirms what a heuristic reports.
 */

const verifyDe =
    "Mit der Tab-Taste durch die Seite gehen: Der Fokus bleibt nie hängen, ist an jedem Element zu sehen und folgt der Reihenfolge, in der die Seite zu lesen ist.";
const verifyEn = "Tab through the page: focus never gets stuck, is visible on every element and follows the order in which the page reads.";

const a11yFocusTrap: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS, SERVICE_BASIS],
    evaluate: (scan) =>
        doneOn(scan, (probes) => probes.focus).flatMap(({ facts, page }) =>
            facts.trap === undefined ? [] : [found(page, { selector: facts.trap }, { count: 1, selectors: [facts.trap] })],
        ),
    fix: {
        change: {
            de: "Am gemeldeten Element dafür sorgen, dass die Tab-Taste den Fokus weiterbewegt: Eigene Tastenbehandlung, die Tab abfängt, entfernen oder so ändern, dass Tab und Umschalt plus Tab das Element verlassen. Ein Dialog darf den Fokus in sich halten, wenn er mit der Rolle `dialog` oder mit `aria-modal` ausgezeichnet ist und sich mit der Escape-Taste schließen lässt. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the reported element, make sure the Tab key moves focus on: remove key handling of your own that catches Tab, or change it so Tab and Shift plus Tab leave the element. A dialog may keep focus inside when it is marked with the role `dialog` or with `aria-modal` and closes with the Escape key. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<div role="dialog" aria-modal="true" aria-label="Hinweis">\n  <button type="button" data-close>Schließen</button>\n</div>',
                language: "html",
                note: {
                    de: "Beispiel: Ein Dialog, der den Fokus hält, ist als Dialog ausgezeichnet und lässt sich schließen.",
                    en: "Example: a dialog that keeps focus is marked as a dialog and can be closed.",
                },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: { de: verifyDe, en: verifyEn },
    },
    group: "accessibility",
    id: "a11y-focus-trap",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` bewegt die Tab-Taste den Fokus nicht mehr weiter oder führt im Kreis, ohne dass ein Dialog geöffnet ist. Der Fokus hängt bei {selector}.",
            recommendation: "Die Tastenbehandlung des genannten Elements ändern, sodass die Tab-Taste den Fokus weiterbewegt.",
            title: "Der Tastaturfokus bleibt hängen",
        },
        en: {
            observation: "On the page `{url}` the Tab key no longer moves focus on, or leads in a circle, with no dialog open. Focus is held at {selector}.",
            recommendation: "Change the key handling of the named element so the Tab key moves focus on.",
            title: "Keyboard focus gets stuck",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yFocusTrap;
