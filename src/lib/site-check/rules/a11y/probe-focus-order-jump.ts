import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { onFocus } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * 2.4.3: focus order. Focus that jumps back up by more than a viewport. One result for each page that shows it. The focus probe presses Tab from the top of the page, up to 60 times
 * (`a11y/probes.server.ts`); a person confirms what a heuristic reports.
 */

const verifyDe =
    "Mit der Tab-Taste durch die Seite gehen: Der Fokus bleibt nie hängen, ist an jedem Element zu sehen und folgt der Reihenfolge, in der die Seite zu lesen ist.";
const verifyEn = "Tab through the page: focus never gets stuck, is visible on every element and follows the order in which the page reads.";

const a11yFocusOrderJump: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: onFocus((facts) => facts.jumps),
    fix: {
        change: {
            de: "Die Reihenfolge der Elemente im HTML an die Reihenfolge anpassen, in der die Seite zu lesen ist, und `tabindex`-Werte über 0 entfernen. Mit `order` im CSS oder absolut positionierte Elemente nur verschieben, wenn die Reihenfolge im HTML dazu passt.",
            en: "Make the order of the elements in the HTML follow the order in which the page reads, and remove `tabindex` values above 0. Move elements with `order` in the CSS or by absolute positioning only when the order in the HTML fits.",
        },
        location: "html",
        verify: { de: verifyDe, en: verifyEn },
    },
    group: "accessibility",
    id: "a11y-focus-order-jump",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` springt der Tastaturfokus bei {nodes} {nodes:Element|Elementen} um mehr als eine Bildschirmhöhe zurück nach oben. {namedDe} Eine Person sollte prüfen, ob die Reihenfolge dem Sinn der Seite folgt.",
            recommendation: "Mit der Tab-Taste durch die Seite gehen und prüfen, ob die Reihenfolge der Bedienelemente der Leserichtung folgt.",
            title: "Der Tastaturfokus springt weit zurück",
        },
        en: {
            observation:
                "On the page `{url}` keyboard focus jumps back up by more than one screen height at {nodes} {nodes:element|elements}. {namedEn} A person should check whether the order follows the sense of the page.",
            recommendation: "Tab through the page and check whether the order of the controls follows the reading direction.",
            title: "Keyboard focus jumps far back",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yFocusOrderJump;
