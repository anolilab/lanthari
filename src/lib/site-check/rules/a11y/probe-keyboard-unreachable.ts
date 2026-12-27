import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { onFocus } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * 2.1.1: keyboard. Controls that can be seen and are enabled, and that the Tab key never reached on a walk through the whole order: a link,
 * button or field with no way to take focus, or an element that acts as a control (an ARIA widget role or a click handler) and cannot take
 * focus at all. Judged only when the walk went round the whole order; one cut off by the cap, a trap, a dialog or a frame says nothing. One
 * result for each page that shows it. A heuristic: a control that is reached by arrow keys inside a widget, or by a key handler of its own,
 * looks the same; a person confirms what is reported.
 */

const verifyDe =
    "Mit der Tab-Taste durch die Seite gehen: Jedes sichtbare Bedienelement erhält den Fokus und lässt sich mit der Enter- oder Leertaste auslösen.";
const verifyEn = "Tab through the page: every visible control receives focus and can be triggered with the Enter or Space key.";

const a11yKeyboardUnreachable: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: onFocus((facts) => facts.unreachable),
    fix: {
        change: {
            de: "Für die gemeldeten Elemente ein echtes Bedienelement verwenden (`button` oder `a` mit `href`), das den Fokus von selbst erhält und mit Enter oder Leertaste auslöst. Lässt sich das nicht ändern, `tabindex=0` setzen, die passende Rolle ergänzen und auf Enter und Leertaste reagieren. Ein `tabindex` über 0 vermeiden.",
            en: "Use a real control for the reported elements (`button`, or `a` with `href`), which takes focus by itself and is triggered with Enter or Space. If that cannot be changed, set `tabindex=0`, add the matching role and react to Enter and Space. Avoid a `tabindex` above 0.",
        },
        examples: [
            {
                code: '<!-- statt <div onclick="open()">Menü</div> -->\n<button type="button" onclick="open()">Menü</button>',
                language: "html",
                note: {
                    de: "Beispiel: ein Knopf, der sich mit der Tastatur erreichen und auslösen lässt.",
                    en: "Example: a button that can be reached and triggered by keyboard.",
                },
            },
        ],
        location: "html",
        verify: { de: verifyDe, en: verifyEn },
    },
    group: "accessibility",
    id: "a11y-keyboard-unreachable",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` {nodes:erhielt|erhielten} {nodes} sichtbare{nodes:s Element, das|Elemente, die} wie {nodes:ein Bedienelement aussieht|Bedienelemente aussehen}, beim Durchtippen mit der Tab-Taste nie den Fokus. {namedDe} Ob {nodes:es|sie} sich auf anderem Weg mit der Tastatur bedienen {nodes:lässt|lassen}, etwa mit den Pfeiltasten in einem Menü, muss eine Person bestätigen.",
            recommendation: "Mit der Tab-Taste prüfen, ob die genannten Elemente erreichbar sind, und sie sonst als echte Bedienelemente auszeichnen.",
            title: "Manche Bedienelemente sind mit der Tastatur nicht zu erreichen",
        },
        en: {
            observation:
                "On the page `{url}` {nodes} visible {nodes:element that looks|elements that look} like {nodes:a control|controls} never received focus when tabbing through the page. {namedEn} A person has to confirm whether {nodes:it can|they can} be operated by keyboard another way, such as with arrow keys inside a menu.",
            recommendation: "Tab through the page to check whether the named elements can be reached, and mark them up as real controls if not.",
            title: "Some controls cannot be reached by keyboard",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yKeyboardUnreachable;
