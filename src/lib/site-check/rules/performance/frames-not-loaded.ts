import { truncateQuote } from "@/lib/site-check/message";
import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { MEASUREMENT_REACH_BASIS, METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * What the measurement did not look at: the frames of a page (a map, a video, a chat). The check loads no frame, because the
 * guard cannot see a redirect inside one, so what a frame fetches, runs and shifts is missing from the page's numbers, and a
 * page with an embed reads better than a visitor sees it. One note for each measured page that had a frame. It is not a
 * finding: it says how far the numbers reach.
 */

const MAX_HOSTS = 3;

const evaluate = (scan: PerformanceScan): RuleResult[] =>
    scan.pages.flatMap((page): RuleResult[] => {
        if (page.state !== "measured" || page.frames === undefined || page.frames.count <= 0) {
            return [];
        }

        const hosts = page.frames.hosts.slice(0, MAX_HOSTS).map((host) => truncateQuote(host));

        return [
            {
                state: "not-tested",
                values: { count: page.frames.count, hosts: hosts.length === 0 ? "-" : hosts.join(", "), reason: METHOD_NOTE, url: page.url },
            },
        ];
    });

const performanceFramesNotLoaded: RuleDefinition<PerformanceScan> = {
    basis: MEASUREMENT_REACH_BASIS,
    evaluate,
    fix: {
        change: {
            de: "Die Seite im Browser mit geöffneten Entwicklerwerkzeugen und gedrosselter Verbindung laden und die Werte mit den eingebetteten Inhalten (Karte, Video, Chat) ansehen. Ein Inhalt, der nicht gleich sichtbar sein muss, lässt sich erst bei einem Klick oder beim Scrollen laden (`loading` mit dem Wert „lazy“ am `<iframe>`).",
            en: 'Load the page in a browser with the developer tools open and a throttled connection and look at the values with the embedded content (map, video, chat). Content that need not be visible at once can be loaded only on a click or when scrolled to (`loading="lazy"` on the `<iframe>`).',
        },
        location: "process",
        verify: {
            de: "Die Werte der Seite mit ihren eingebetteten Inhalten sind von Hand gemessen und notiert.",
            en: "The values of the page with its embedded content are measured by hand and on record.",
        },
    },
    group: "performance",
    id: "performance-frames-not-loaded",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Eingebettete Frames ({count}) wurden auf der Seite `{url}` bei der Messung nicht geladen, zum Beispiel von {hosts}. Was sie laden, ausführen und verschieben, steckt nicht in den Werten. Für Besucher können die Werte schlechter sein.",
            recommendation:
                "Die Seite mit den eingebetteten Inhalten von Hand messen, zum Beispiel in den Entwicklertools des Browsers mit gedrosselter Verbindung.",
            title: "Eingebettete Frames wurden bei der Ladezeit nicht geladen",
        },
        en: {
            observation:
                "Embedded frames ({count}) on the page `{url}` were not loaded in the measurement, for example from {hosts}. What they load, run and shift is not in the values; the values can be worse for visitors.",
            recommendation:
                "Measure the page with its embedded content by hand, for example in the developer tools of the browser with a throttled connection.",
            title: "Embedded frames were not loaded in the load time measurement",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performanceFramesNotLoaded;
