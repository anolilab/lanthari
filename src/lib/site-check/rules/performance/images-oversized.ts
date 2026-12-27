import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS, IMAGE_MIN_KB, kilobytes, measuredPages } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * An image over 100 KB is delivered more than 1.5 times wider than it is shown (in the device pixels of the phone). Looked at
 * are the three largest images of the page by bytes. Reported once per measured page, with the largest such image named.
 */

const performanceImagesOversized: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan) =>
        measuredPages(scan).flatMap(({ metrics, url }): RuleResult[] => {
            const oversized = metrics.images.filter((image) => image.isOversized);
            const [largest] = oversized;

            return largest === undefined
                ? []
                : [
                      {
                          state: "found",
                          values: { count: oversized.length, limit: IMAGE_MIN_KB, name: largest.name || "?", sizeKb: kilobytes(largest.bytes), url },
                      },
                  ];
        }),
    fix: {
        change: {
            de: "Große Bilder in der Größe ausliefern, in der sie angezeigt werden, mit `srcset` und `sizes` für verschiedene Bildschirmbreiten und in einem modernen Format wie WebP oder AVIF.",
            en: "Serve large images at the size they are shown, with `srcset` and `sizes` for different screen widths and in a modern format such as WebP or AVIF.",
        },
        examples: [
            {
                code: '<img src="/foto-800.webp" srcset="/foto-400.webp 400w, /foto-800.webp 800w" sizes="(min-width: 800px) 800px, 100vw" width="800" height="450" alt="">',
                language: "html",
            },
        ],
        location: "content",
        verify: {
            de: "In den Entwicklertools des Browsers im Reiter Netzwerk ist jedes Bild über 100 KB höchstens 1,5-mal so breit, wie es auf dem Handy angezeigt wird.",
            en: "In the developer tools of the browser, in the Network tab, every image over 100 KB is at most 1.5 times as wide as it is shown on the phone.",
        },
    },
    group: "performance",
    id: "performance-images-oversized",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` {count:wird ein Bild|werden mehrere Bilder} über {limit} KB deutlich größer geliefert, als {count:es|sie} angezeigt {count:wird|werden}, nämlich mehr als 1,5-mal so breit. Das größte davon ist {name} mit {sizeKb} KB.",
            recommendation: "Große Bilder in der angezeigten Größe und in einem modernen Format ausliefern.",
            title: "Bilder sind größer als nötig",
        },
        en: {
            observation:
                "On the page `{url}` {count:an image over|images over} {limit} KB {count:is|are} delivered much larger than {count:it is|they are} shown, more than 1.5 times as wide. The largest of them is {name} at {sizeKb} KB.",
            recommendation: "Serve large images at the size they are shown and in a modern format.",
            title: "Images are larger than needed",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performanceImagesOversized;
