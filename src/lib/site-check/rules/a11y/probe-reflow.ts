import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { doneOn, found, namedValues } from "@/lib/site-check/rules/a11y/probe-shared";
import { SERVICE_BASIS, WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * WCAG 1.4.10: at a viewport 320 CSS px wide (400 % zoom on a 1280 px screen) content must not need scrolling in two directions.
 * The probe sets that width and measures whether the page scrolls sideways, and names the outermost elements that stick out, apart
 * from data tables, code, maps and media, which the criterion excepts. One result for each page that scrolls. Whether the part that
 * needs two-dimensional scrolling is allowed, and whether content or function is lost, a person decides.
 */

const a11yReflowHorizontalScroll: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS, SERVICE_BASIS],
    evaluate: (scan) =>
        doneOn(scan, (probes) => probes.reflow).flatMap(({ facts, page }) =>
            facts.overflows ? [found(page, namedValues(facts.elements), facts.elements)] : [],
        ),
    fix: {
        change: {
            de: "Feste Breiten und Mindestbreiten der gemeldeten Elemente im CSS durch fließende Maße ersetzen, etwa durch eine maximale Breite von 100 Prozent, Prozentwerte oder ein Raster mit Umbruch, und Bilder auf die Breite des Inhalts begrenzen. Lange Wörter und Adressen mit `overflow-wrap` umbrechen. Tabellen, Code, Karten und Medien dürfen breiter sein. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Replace fixed widths and minimum widths of the reported elements in the CSS with fluid sizes, such as a maximum width of 100 percent, percentages or a grid that wraps, and limit images to the width of the content. Break long words and addresses with `overflow-wrap`. Tables, code, maps and media may be wider. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: ".card { width: 100%; max-width: 40rem; }\nimg { max-width: 100%; height: auto; }\np, li { overflow-wrap: anywhere; }",
                language: "css",
                note: {
                    de: "Beispiel für fließende Breiten statt fester Pixelwerte.",
                    en: "Example of fluid widths in place of fixed pixel values.",
                },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Browser die Fensterbreite auf 320 Pixel stellen oder auf 400 Prozent zoomen: Die Seite lässt sich nicht seitlich scrollen, und kein Inhalt und keine Funktion geht verloren.",
            en: "In the browser, set the window width to 320 pixels or zoom to 400 percent: the page does not scroll sideways, and no content or function is lost.",
        },
    },
    group: "accessibility",
    id: "a11y-reflow-horizontal-scroll",
    kind: "measured",
    messages: {
        de: {
            observation: "Bei einer Fensterbreite von 320 CSS-Pixeln lässt sich die Seite `{url}` seitlich scrollen. {namedDe}",
            recommendation:
                "Die Breite der genannten Elemente an die Fensterbreite anpassen, damit der Inhalt bei 320 Pixeln ohne seitliches Scrollen lesbar bleibt. Tabellen, Code, Karten und Medien sind davon ausgenommen.",
            title: "Die Seite lässt sich bei 320 Pixeln Breite seitlich scrollen",
        },
        en: {
            observation: "At a window width of 320 CSS pixels the page `{url}` scrolls sideways. {namedEn}",
            recommendation:
                "Fit the width of the named elements to the window width, so the content stays readable at 320 pixels without scrolling sideways. Tables, code, maps and media are excepted.",
            title: "The page scrolls sideways at a width of 320 pixels",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-fix-layout-and-focus",
};

export default a11yReflowHorizontalScroll;
