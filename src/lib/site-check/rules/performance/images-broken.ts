import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { measuredPages } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A page shows an image whose address answers 404, 410 or a server error, so a visitor sees a gap or a broken-image sign. Measured in the
 * browser on the pages of the speed measurement (`performance/metrics.ts` says which images count). An image the check itself refused, one it
 * was turned away from (401, 403, 429) and one that was not asked for yet is never reported. One result per page; the file is named in plain
 * text, so the finding keeps its anchor when another image breaks.
 */

const performanceImagesBroken: RuleDefinition<PerformanceScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Ein Bild, das eine Seite einbindet, lässt sich laden",
            referenceEn: "An image that a page embeds can be loaded",
        },
    ],
    evaluate: (scan) =>
        measuredPages(scan).flatMap(({ metrics: { brokenImages }, url }): RuleResult[] =>
            brokenImages === undefined || brokenImages.count === 0
                ? []
                : [{ state: "found", values: { count: brokenImages.count, name: brokenImages.name || "?", status: brokenImages.status, url } }],
        ),
    fix: {
        change: {
            de: "Die fehlende Bilddatei wieder hochladen oder die Adresse im `src` oder `srcset` auf die Datei ändern, die es heute gibt. Wird das Bild nicht mehr gebraucht, das Element entfernen. Bei einem Status ab 500 zuerst im Protokoll des Servers nach dem Fehler sehen.",
            en: "Upload the missing image file again or change the address in `src` or `srcset` to the file that exists today. If the image is no longer needed, remove the element. For a status of 500 or more, look for the error in the server log first.",
        },
        location: "content",
        verify: {
            de: "In den Entwicklertools des Browsers im Reiter Netzwerk antwortet auf der Seite kein Bild mit dem Status 404, 410 oder einem Status ab 500.",
            en: "In the developer tools of the browser, in the Network tab, no image on the page answers with status 404, 410 or a status of 500 or more.",
        },
    },
    group: "performance",
    id: "performance-images-broken",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` {count:lädt ein Bild|laden Bilder} nicht (Anzahl: {count}), weil {count:seine Adresse|ihre Adressen} mit einem Fehler {count:antwortet|antworten}. {count:Es ist|Das erste davon ist} {name} mit dem Status {status}. Besucher sehen dort eine Lücke oder ein Zeichen für ein fehlendes Bild.",
            recommendation: "Die Bilddatei wieder bereitstellen, die Adresse berichtigen oder das Bild entfernen.",
            title: "Bilder auf der Seite laden nicht",
        },
        en: {
            observation:
                "On the page `{url}` {count:an image does|images do} not load (number: {count}) because {count:its address answers|their addresses answer} with an error. {count:It is|The first of them is} {name} with status {status}. Visitors see a gap or a broken-image sign there.",
            recommendation: "Make the image file available again, correct the address or remove the image.",
            title: "Images on the page do not load",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "performance-broken-images",
};

export default performanceImagesBroken;
