import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS, LIMITS, perPage, shift, shiftDe, tier } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The page's content jumps while it loads: a layout shift score over 0.1 is high, over 0.25 very high. Shifts that follow a
 * click or a key press are not counted. Reported once per measured page.
 */

const performanceClsHigh: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan) =>
        perPage(
            scan,
            ({ cls }) => tier(cls, LIMITS.layoutShift),
            ({ cls }, url) => {
                return { shift: shift(cls), shiftDe: shiftDe(cls), url };
            },
        ),
    fix: {
        change: {
            de: "Bildern und Videos die Attribute `width` und `height` geben, für Einbettungen, Anzeigen und Banner den Platz vorab reservieren und Schriften so laden, dass der Text beim Wechsel nicht springt. Inhalte nicht über bereits sichtbare Inhalte einfügen.",
            en: "Give images and videos the `width` and `height` attributes, reserve the space for embeds, ads and banners in advance and load fonts so that the text does not jump when they swap. Do not insert content above content that is already visible.",
        },
        examples: [
            { code: '<img src="/bild.webp" alt="" width="800" height="450">', language: "html" },
            { code: ".banner { min-height: 120px; }", language: "css" },
        ],
        location: "html",
        verify: {
            de: "In den Entwicklertools des Browsers mit einer Drosselung auf etwa 1,6 Mbit/s und 150 Millisekunden Latenz messen: Die Seite springt beim Laden nicht, und der Wert liegt bei höchstens 0,1.",
            en: "Measure in the developer tools of the browser with throttling set to about 1.6 Mbit/s and 150 milliseconds of latency: the page does not jump while loading and the value is at most 0.1.",
        },
    },
    group: "performance",
    id: "performance-cls-high",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` springen Inhalte beim Laden. Der Wert für die Layoutverschiebung beträgt {shiftDe}. Gemessen wurde wie auf einem Mittelklasse-Handy über langsames 4G. Bis 0,1 gilt als gut, über 0,25 als schlecht.",
            recommendation:
                "Bildern und Videos Breite und Höhe geben, Platz für Einbettungen und Banner reservieren und keine Inhalte über sichtbare Inhalte einfügen.",
            title: "Inhalte der Seite springen beim Laden",
        },
        en: {
            observation:
                "On the page `{url}` content jumps while it loads. The layout shift value is {shift}. It was measured as on a mid-range phone over slow 4G. Up to 0.1 is good, over 0.25 is poor.",
            recommendation: "Give images and videos a width and height, reserve space for embeds and banners and do not insert content above visible content.",
            title: "Content of the page jumps while it loads",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "performance-load-time",
};

export default performanceClsHigh;
