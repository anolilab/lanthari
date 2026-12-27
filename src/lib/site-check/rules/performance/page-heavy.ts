import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS, LIMITS, lowTier, megabytes, megabytesDe, perPage } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The page transfers a lot of data: over 3 MB is much, over 6 MB very much. Counted on the wire, compressed as sent. Reported once per measured page. */

const performancePageHeavy: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan) =>
        perPage(
            scan,
            ({ totalBytes }) => lowTier(totalBytes, LIMITS.weight),
            ({ images, totalBytes }, url) => {
                const imageBytes = images.reduce((sum, image) => sum + image.bytes, 0);

                return {
                    imageMegabytes: megabytes(imageBytes),
                    imageMegabytesDe: megabytesDe(imageBytes),
                    megabytes: megabytes(totalBytes),
                    megabytesDe: megabytesDe(totalBytes),
                    url,
                };
            },
        ),
    fix: {
        change: {
            de: "Bilder verkleinern und in einem modernen Format ausliefern, Videos nicht automatisch laden, nicht benötigte Skripte, Schriftschnitte und Bibliotheken entfernen und die Übertragung komprimieren.",
            en: "Shrink images and serve them in a modern format, do not load videos automatically, remove scripts, font weights and libraries that are not needed and compress the transfer.",
        },
        location: "content",
        verify: {
            de: "In den Entwicklertools des Browsers im Reiter Netzwerk bei leerem Zwischenspeicher neu laden: Die übertragene Datenmenge liegt unter 3 MB.",
            en: "In the developer tools of the browser, reload with an empty cache and look at the Network tab: the amount of data transferred is under 3 MB.",
        },
    },
    group: "performance",
    id: "performance-page-heavy",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seite `{url}` überträgt beim Laden {megabytesDe} MB. Als Richtwert gelten bis zu 3 MB als üblich, über 6 MB als sehr viel. Die größten Bilder machen davon zusammen {imageMegabytesDe} MB aus.",
            recommendation: "Bilder verkleinern, Videos nicht automatisch laden und nicht benötigte Skripte und Schriften entfernen.",
            title: "Die Seite überträgt viele Daten",
        },
        en: {
            observation:
                "The page `{url}` transfers {megabytes} MB when it loads. Up to 3 MB is customary as a guide, over 6 MB is a lot. The largest images make up {imageMegabytes} MB of it together.",
            recommendation: "Shrink images, do not load videos automatically and remove scripts and fonts that are not needed.",
            title: "The page transfers a lot of data",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performancePageHeavy;
