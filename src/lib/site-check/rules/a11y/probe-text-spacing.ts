import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { doneOn, found, namedValues } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * WCAG 1.4.12: content must stay whole when a person raises line height to 1.5, paragraph spacing to 2, letter spacing to 0.12 and
 * word spacing to 0.16 times the font size. The probe applies that spacing through a style sheet it removes again, and reports
 * text elements that are cut off afterwards and were not before (hidden overflow). A box that already cut its text, one that
 * shows an ellipsis or a line clamp, and one without a size are left out. It is a heuristic: a cut-off box may hold decoration,
 * and a spacing sheet that loses against the page's own rules shows less than a person's own sheet would, so a person confirms it.
 */

const a11yTextSpacingClipped: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: (scan) =>
        doneOn(scan, (probes) => probes.spacing).flatMap(({ facts, page }) =>
            facts.clipped.count > 0 ? [found(page, namedValues(facts.clipped), facts.clipped)] : [],
        ),
    fix: {
        change: {
            de: "Bei den gemeldeten Elementen die feste Höhe (`height`) durch `min-height` oder die Höhe des Inhalts ersetzen und `overflow: hidden` entfernen oder auf eine Fläche beschränken, die nie Text enthält. Zeilenhöhe und Abstände in Einheiten wie `em` oder `rem` angeben, damit sie mit der Schrift wachsen.",
            en: "On the reported elements, replace a fixed height (`height`) with `min-height` or the height of the content, and remove `overflow: hidden` or limit it to an area that never holds text. Give line height and spacing in units such as `em` or `rem`, so they grow with the text.",
        },
        examples: [
            {
                code: ".teaser { min-height: 4rem; overflow: visible; }\n.teaser p { line-height: 1.5; }",
                language: "css",
                note: {
                    de: "Beispiel: Die Höhe wächst mit dem Text, nichts wird abgeschnitten.",
                    en: "Example: the height grows with the text and nothing is cut off.",
                },
            },
        ],
        location: "html",
        verify: {
            de: "Mit einem Lesezeichen oder einer Erweiterung für Textabstände (Zeilenhöhe 1,5, Absatzabstand 2, Buchstabenabstand 0,12, Wortabstand 0,16) bleibt der Text an den genannten Stellen vollständig sichtbar.",
            en: "With a bookmarklet or an extension for text spacing (line height 1.5, paragraph spacing 2, letter spacing 0.12, word spacing 0.16), the text at the named places stays fully visible.",
        },
    },
    group: "accessibility",
    id: "a11y-text-spacing-clipped",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` wird Text abgeschnitten, nachdem Zeilenhöhe, Absatzabstand, Buchstabenabstand und Wortabstand wie in WCAG 1.4.12 vergrößert wurden. {namedDe} Ob dabei Inhalt verloren geht, muss eine Person bestätigen.",
            recommendation:
                "Die genannten Stellen mit vergrößerten Textabständen ansehen und die feste Höhe oder das verdeckte Überlaufen entfernen, wenn Text fehlt.",
            title: "Text wird bei größeren Textabständen abgeschnitten",
        },
        en: {
            observation:
                "On the page `{url}` text is cut off after line height, paragraph spacing, letter spacing and word spacing were raised as in WCAG 1.4.12. {namedEn} A person has to confirm whether content is lost.",
            recommendation: "Look at the named places with larger text spacing, and remove the fixed height or the hidden overflow where text is missing.",
            title: "Text is cut off at larger text spacing",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yTextSpacingClipped;
