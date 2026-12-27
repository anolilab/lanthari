import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { onFocus } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * 2.4.3: focus order against the order the page reads in. The focus probe presses Tab and notes where each element sits on the page; an
 * element that focus reaches by going back up the page (not into the next column), or back to the left along a row, is named. It reuses the
 * walk of the focus probe and adds no steps in the browser. A heuristic with a known rate of false alarms: `order` in a flex or grid layout,
 * menus that open on focus and elements placed with `position` give the same picture without harm, so the finding never rises above low. One
 * result for each page that shows it.
 */

const verifyDe =
    "Mit der Tab-Taste durch die Seite gehen: Die Reihenfolge der Bedienelemente folgt der Leserichtung, oder ein Grund für die Abweichung ist klar.";
const verifyEn = "Tab through the page: the order of the controls follows the reading direction, or the reason for the difference is clear.";

const a11yFocusOrderVisual: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: onFocus((facts) => facts.visualOrder),
    fix: {
        change: {
            de: "Prüfen, ob die Reihenfolge der Elemente im HTML der Reihenfolge entspricht, in der die Seite zu lesen ist, und `order`, `row-reverse`, `column-reverse` und absolute Positionierung nur einsetzen, wenn die Reihenfolge der Bedienung dazu passt. Ist die Abweichung gewollt und für die Bedienung ohne Nachteil, ist nichts zu ändern.",
            en: "Check that the order of the elements in the HTML matches the order in which the page reads, and use `order`, `row-reverse`, `column-reverse` and absolute positioning only when the order of use still makes sense. If the difference is intended and does not hinder use, nothing needs to change.",
        },
        location: "html",
        verify: { de: verifyDe, en: verifyEn },
    },
    group: "accessibility",
    id: "a11y-focus-order-visual",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` springt der Tastaturfokus bei {nodes} {nodes:Element|Elementen} entgegen der Leserichtung zurück, nach oben oder in der Zeile nach links. {namedDe} Das kann auch gewollt sein, etwa bei einer Anordnung mit CSS oder einem Menü, das sich bei Fokus öffnet. Eine Person sollte prüfen, ob die Reihenfolge dem Sinn der Seite folgt.",
            recommendation: "Mit der Tab-Taste durch die Seite gehen und prüfen, ob die Reihenfolge der Bedienelemente dem Sinn der Seite folgt.",
            title: "Der Tastaturfokus weicht an manchen Stellen von der Leserichtung ab",
        },
        en: {
            observation:
                "On the page `{url}` keyboard focus moves against the reading direction at {nodes} {nodes:element|elements}, back up the page or to the left along a row. {namedEn} This can be intended, for example with a layout set in CSS or a menu that opens on focus. A person should check whether the order follows the sense of the page.",
            recommendation: "Tab through the page and check whether the order of the controls follows the sense of the page.",
            title: "Keyboard focus departs from the reading direction in places",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yFocusOrderVisual;
