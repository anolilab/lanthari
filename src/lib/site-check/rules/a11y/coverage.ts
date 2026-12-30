import { computeCoverage, criteriaLine } from "@/lib/site-check/a11y/coverage";
import { STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";
import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS, WCAG_BASIS } from "@/lib/site-check/rules/a11y/shared";
import { METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The coverage statement: how many WCAG criteria have an automated rule, computed from the rule metadata of the axe
 * version that ran, and the list of those that do not. It is a `not-tested` result on purpose: it goes to the list of
 * what was not checked, never to the list of what is fine, so a run with no findings cannot read as a pass. It is
 * emitted for every scan, also when no page could be scanned. Its reason code is `method-note`, so the report shows this text.
 */

const a11yCoverage: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS, WCAG_BASIS],
    evaluate: (scan) => {
        const coverage = computeCoverage(scan.rules);

        return [
            {
                state: "not-tested",
                values: {
                    automated: coverage.automated,
                    baselineAutomated: coverage.baselineAutomated,
                    baselineTotal: coverage.baselineTotal,
                    criteria: criteriaLine(coverage.notAutomated),
                    pages: scan.pages.filter((page) => page.state === "scanned").length,
                    reason: METHOD_NOTE,
                    rest: coverage.total - coverage.automated,
                    total: coverage.total,
                    version: scan.axeVersion,
                },
            },
        ];
    },
    fix: {
        change: {
            de: "Die Kriterien ohne automatische Regel von Hand prüfen, mit der Tastatur und einem Screenreader, und das Ergebnis je Kriterium festhalten.",
            en: "Check the criteria that have no automated rule by hand, with the keyboard and a screen reader, and record the result per criterion.",
        },
        location: "process",
        verify: {
            de: "Für jedes Erfolgskriterium ohne automatische Regel gibt es ein notiertes Ergebnis, und alle Funktionen der Seite lassen sich allein mit der Tastatur bedienen.",
            en: "Every success criterion without an automated rule has a noted result, and all functions of the page can be operated with the keyboard alone.",
        },
    },
    group: "accessibility",
    id: "a11y-coverage",
    kind: "measured",
    messages: {
        de: {
            observation: [
                "Für {automated} von {total} Erfolgskriterien der WCAG 2.2 (Stufe A und AA) gibt es eine automatische Regel von axe-core {version} oder einen Test im Browser, für {baselineAutomated} von {baselineTotal} der WCAG 2.1 als Grundlage. Die Tests im Browser prüfen Umbruch bei 320 Pixeln, Textabstände und Tastaturfokus auf den ersten Seiten der Auswahl. Die übrigen Kriterien muss eine Person prüfen. Eine Regel zu einem Kriterium prüft oft nur einen Teil davon, auch dafür braucht es eine Person. Ohne automatische Regel sind folgende Kriterien: {criteria}. Dass kein Overlay-Widget für Barrierefreiheit gefunden wurde, heißt nicht, dass keines geladen wird. Die Prüfung sieht nur Adressen im Quelltext und vor jedem Klick, kein Widget, das erst nach einer Einwilligung nachgeladen wird.",
                STANDARD_LINE.de,
            ].join(" "),
            recommendation:
                "Die Seiten zusätzlich von Hand prüfen, mit der Tastatur und mit einem Screenreader, und die Kriterien ohne automatische Regel durchgehen.",
            title: "Für {automated} von {total} Erfolgskriterien gibt es eine automatische Regel",
        },
        en: {
            observation: [
                "An axe-core {version} rule or a browser test covers {automated} of {total} WCAG 2.2 success criteria at level A and AA, and {baselineAutomated} of {baselineTotal} of the WCAG 2.1 baseline. The browser tests measure reflow at 320 pixels, text spacing and keyboard focus on the first pages of the selection. The rest need a person. A rule tagged to a criterion often tests only part of it, which needs a person too. Without an automated rule: {criteria}. That no accessibility overlay widget was found does not mean that none is loaded: the check sees only addresses in the page source and before any click, not a widget that is added after a consent choice.",
                STANDARD_LINE.en,
            ].join(" "),
            recommendation:
                "Also check the pages by hand, with the keyboard and with a screen reader, and go through the criteria that have no automated rule.",
            title: "{automated} of {total} success criteria have an automated rule",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yCoverage;
