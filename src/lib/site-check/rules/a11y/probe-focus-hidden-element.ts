import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { onFocus } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Focus on an element nobody can see (no size, transparent, outside the window). One result for each page that shows it. The focus probe presses Tab from the top of the page, up to 60 times
 * (`a11y/probes.server.ts`); a person confirms what a heuristic reports.
 */

const verifyDe =
    "Mit der Tab-Taste durch die Seite gehen: Der Fokus bleibt nie hängen, ist an jedem Element zu sehen und folgt der Reihenfolge, in der die Seite zu lesen ist.";
const verifyEn = "Tab through the page: focus never gets stuck, is visible on every element and follows the order in which the page reads.";

const a11yFocusHiddenElement: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: onFocus((facts) => facts.hidden),
    fix: {
        change: {
            de: "Elemente, die niemand sehen soll, aus der Tab-Reihenfolge nehmen, mit `tabindex` und dem Wert -1, mit dem Attribut `hidden` oder mit `inert`. Elemente, die der Fokus erreichen soll, sichtbar machen, etwa einen Link zum Überspringen, der bei Fokus ins Bild rückt.",
            en: "Take elements nobody should see out of the tab order, with `tabindex` set to -1, with the `hidden` attribute or with `inert`. Make elements that focus should reach visible, for example a skip link that moves into view on focus.",
        },
        location: "html",
        verify: { de: verifyDe, en: verifyEn },
    },
    group: "accessibility",
    id: "a11y-focus-hidden-element",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` erreicht der Tastaturfokus {nodes} {nodes:Element, das|Elemente, die} nicht zu sehen {nodes:ist|sind}. Es hat keine Größe, ist durchsichtig oder liegt außerhalb des Fensters. {namedDe} Eine Person sollte prüfen, ob an anderer Stelle sichtbar wird, wo der Fokus ist.",
            recommendation: "Verborgene Elemente aus der Tab-Reihenfolge nehmen oder sichtbar machen, wenn sie den Fokus erhalten sollen.",
            title: "Der Tastaturfokus erreicht Elemente, die nicht zu sehen sind",
        },
        en: {
            observation:
                "On the page `{url}` keyboard focus reaches {nodes} {nodes:element|elements} that cannot be seen: without size, transparent or outside the window. {namedEn} A person should check whether focus shows somewhere else.",
            recommendation: "Take hidden elements out of the tab order, or make them visible if they should receive focus.",
            title: "Keyboard focus reaches elements that cannot be seen",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yFocusHiddenElement;
