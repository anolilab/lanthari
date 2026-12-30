import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { onFocus } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * 2.4.7: focus visible. Compares the look of each focused element with its look without focus. One result for each page that shows it. The focus probe presses Tab from the top of the page, up to 60 times
 * (`a11y/probes.server.ts`); a person confirms what a heuristic reports.
 */

const verifyDe =
    "Mit der Tab-Taste durch die Seite gehen: Der Fokus bleibt nie hängen, ist an jedem Element zu sehen und folgt der Reihenfolge, in der die Seite zu lesen ist.";
const verifyEn = "Tab through the page: focus never gets stuck, is visible on every element and follows the order in which the page reads.";

const a11yFocusNotVisible: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: onFocus((facts) => facts.notVisible),
    fix: {
        change: {
            de: "Für die gemeldeten Elemente einen sichtbaren Fokus im CSS festlegen, etwa mit `:focus-visible` einen Umriss von mindestens 2 Pixeln, der sich vom Hintergrund abhebt. Einen Umriss nicht mit `outline: none` entfernen, ohne einen anderen sichtbaren Fokus dafür zu setzen.",
            en: "Set a visible focus in the CSS for the reported elements, for example with `:focus-visible` an outline of at least 2 pixels that stands out from the background. Do not remove an outline with `outline: none` without setting another visible focus in its place.",
        },
        examples: [
            {
                code: "a:focus-visible,\nbutton:focus-visible {\n  outline: 3px solid #1a56db;\n  outline-offset: 2px;\n}",
                language: "css",
                note: { de: "Beispiel für einen sichtbaren Fokus.", en: "Example of a visible focus." },
            },
        ],
        location: "html",
        verify: { de: verifyDe, en: verifyEn },
    },
    group: "accessibility",
    id: "a11y-focus-not-visible",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` ändert sich bei {nodes} {nodes:Element|Elementen} nichts am Aussehen, wenn {nodes:es|sie} den Tastaturfokus {nodes:erhält|erhalten}. Umriss, Schatten, Rahmen und Farben bleiben gleich. {namedDe} Ob der Fokus anders zu erkennen ist, muss eine Person bestätigen.",
            recommendation: "Mit der Tab-Taste prüfen, ob an den genannten Elementen der Fokus zu sehen ist, und einen sichtbaren Fokus ergänzen, wenn nicht.",
            title: "Der Tastaturfokus ist an manchen Elementen nicht zu sehen",
        },
        en: {
            observation:
                "On the page `{url}` {nodes} {nodes:element looks|elements look} the same with keyboard focus as without. Outline, shadow, border and colours do not change. {namedEn} A person has to confirm whether focus shows in another way.",
            recommendation: "Tab to the named elements to check whether focus can be seen, and add a visible focus if not.",
            title: "Keyboard focus cannot be seen on some elements",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yFocusNotVisible;
