import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS, LIMITS, perPage, seconds, secondsDe, tier } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The largest element of the page (usually a picture or a heading) shows late: over 2.5 seconds is slow, over 4 seconds is
 * very slow, measured on a mid-range phone over slow 4G. Reported once per measured page.
 */

const performanceLcpSlow: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan) =>
        perPage(
            scan,
            ({ lcp }) => (lcp === undefined ? undefined : tier(lcp, LIMITS.largestPaint)),
            ({ lcp, lcpElement }, url) => {
                return {
                    element: lcpElement || "unknown",
                    elementDe: lcpElement || "unbekannt",
                    seconds: seconds(lcp ?? 0),
                    secondsDe: secondsDe(lcp ?? 0),
                    url,
                };
            },
        ),
    fix: {
        change: {
            de: "Das größte Bild im sichtbaren Bereich verkleinern und in einem modernen Format (WebP oder AVIF) in der Größe ausliefern, in der es angezeigt wird. Es nicht verzögert laden, ihm das Attribut `fetchpriority` mit dem Wert `high` geben und die Antwortzeit des Servers prüfen. Skripte und Stile, die die Darstellung blockieren, später laden.",
            en: 'Shrink the largest image in the visible area and serve it in a modern format (WebP or AVIF) at the size it is shown. Do not lazy-load it, give it `fetchpriority="high"` and check the response time of the server. Load scripts and styles that block rendering later.',
        },
        examples: [
            {
                code: '<img src="/hero-800.webp" srcset="/hero-400.webp 400w, /hero-800.webp 800w" sizes="100vw" width="800" height="450" fetchpriority="high" alt="">',
                language: "html",
            },
        ],
        location: "html",
        verify: {
            de: "In den Entwicklertools des Browsers mit einer Drosselung auf etwa 1,6 Mbit/s und 150 Millisekunden Latenz messen: Der größte Inhalt erscheint nach höchstens 2,5 Sekunden.",
            en: "Measure in the developer tools of the browser with throttling set to about 1.6 Mbit/s and 150 milliseconds of latency: the largest content appears after at most 2.5 seconds.",
        },
    },
    group: "performance",
    id: "performance-lcp-slow",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` erscheint der größte Inhalt erst nach {secondsDe} Sekunden. Gemessen wurde wie auf einem Mittelklasse-Handy über langsames 4G. Bis 2,5 Sekunden gilt als gut, über 4 Sekunden als schlecht. Der größte Inhalt ist: {elementDe}.",
            recommendation:
                "Das größte Bild verkleinern, in einem modernen Format und in der angezeigten Größe ausliefern, nicht verzögert laden und die Antwortzeit des Servers prüfen.",
            title: "Der größte Inhalt der Seite erscheint spät",
        },
        en: {
            observation:
                "On the page `{url}` the largest content appears only after {seconds} seconds. It was measured as on a mid-range phone over slow 4G. Up to 2.5 seconds is good, over 4 seconds is poor. The largest content is: {element}.",
            recommendation:
                "Shrink the largest image, serve it in a modern format at the size it is shown, do not lazy-load it and check the response time of the server.",
            title: "The largest content of the page appears late",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "performance-load-time",
};

export default performanceLcpSlow;
