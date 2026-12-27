import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import type { ProbeName } from "@/lib/site-check/rules/a11y/probe-shared";
import { failedOn } from "@/lib/site-check/rules/a11y/probe-shared";
import { WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A browser probe (reflow, text spacing, focus) that gave no result on a page that axe scanned: it ran out of time, or the page broke
 * it. Reported as not tested with its reason code, never as a page without findings. A page that was not probed at all (past the
 * pages the probes run on, or a page axe could not scan) is not listed here: nothing was asked of it, and the coverage statement says
 * which criteria the probes reach.
 */

const NAMES: Readonly<Record<ProbeName, { de: string; en: string }>> = {
    focus: { de: "Tastaturfokus", en: "keyboard focus" },
    reflow: { de: "Umbruch bei 320 Pixeln Breite", en: "reflow at 320 pixels" },
    spacing: { de: "Textabstände", en: "text spacing" },
};

const PROBES: ReadonlyArray<ProbeName> = ["focus", "reflow", "spacing"];

const a11yProbeNotRun: RuleDefinition<AccessibilityScan> = {
    basis: [WCAG_BASIS],
    evaluate: (scan): RuleResult[] =>
        PROBES.flatMap((name) =>
            failedOn(scan, name).map(({ page, reason }): RuleResult => {
                return { state: "not-tested", values: { count: 1, probeDe: NAMES[name].de, probeEn: NAMES[name].en, reason, url: page.url } };
            }),
        ),
    fix: {
        change: {
            de: "Die Seite im Browser öffnen und von Hand prüfen: mit der Tab-Taste durchgehen, die Fensterbreite auf 320 Pixel stellen und Textabstände vergrößern. Dauert die Seite lange zum Laden oder reagiert sie nicht, zuerst die Ursache dafür beheben.",
            en: "Open the page in the browser and check it by hand: tab through it, set the window width to 320 pixels and increase the text spacing. If the page is slow to load or does not respond, first fix the cause.",
        },
        location: "process",
        verify: {
            de: "Das Ergebnis der Prüfung von Hand für Tastaturfokus, Umbruch bei 320 Pixeln und Textabstände ist notiert.",
            en: "The result of the manual check for keyboard focus, reflow at 320 pixels and text spacing is on record.",
        },
    },
    group: "accessibility",
    id: "a11y-probe-not-run",
    kind: "measured",
    messages: {
        de: {
            observation: "Der Test zu {probeDe} wurde auf der Seite `{url}` nicht abgeschlossen.",
            recommendation: "Die Prüfung später wiederholen oder die Seite von Hand prüfen. Frühere Beobachtungen zu dieser Seite bleiben bis dahin stehen.",
            title: "Ein Browser-Test zu Tastatur, Umbruch oder Textabständen wurde nicht abgeschlossen",
        },
        en: {
            observation: "The test for {probeEn} did not finish on the page `{url}`.",
            recommendation: "Run the check again later or check the page by hand. Earlier observations about this page stay until then.",
            title: "A browser test for keyboard, reflow or text spacing did not finish",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yProbeNotRun;
