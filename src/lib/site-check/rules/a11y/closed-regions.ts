import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { AXE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import { METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * What the run did not look at: parts of a page that were hidden when it ran. axe does not test hidden regions such as
 * inactive menus or modal windows (its API documentation), and the runner puts axe into the main frame only, so content
 * inside frames is not reached either. Emitted for every scan, as a `not-tested` result with the reason code `method-note`.
 */

const a11yClosedRegions: RuleDefinition<AccessibilityScan> = {
    basis: [AXE_BASIS],
    evaluate: (scan) => [{ state: "not-tested", values: { pages: scan.pages.filter((page) => page.state === "scanned").length, reason: METHOD_NOTE } }],
    fix: {
        change: {
            de: "Menüs, Dialoge und eingebettete `<iframe>`-Inhalte im Browser öffnen und im geöffneten Zustand mit der Tastatur und einem Screenreader prüfen, jeweils gegen die Erfolgskriterien der WCAG.",
            en: "Open menus, dialogs and embedded `<iframe>` content in the browser and check them in the open state with the keyboard and a screen reader, each against the WCAG success criteria.",
        },
        location: "process",
        verify: {
            de: "Für jedes Menü, jeden Dialog und jeden eingebetteten Frame liegt ein notiertes Ergebnis der Prüfung im geöffneten Zustand vor.",
            en: "For every menu, dialog and embedded frame, a noted result of the check in the open state exists.",
        },
    },
    group: "accessibility",
    id: "a11y-closed-regions",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Menüs und Dialoge, die geschlossen waren, wurden nicht geprüft. Dasselbe gilt für Inhalte in eingebetteten Frames. Betroffen sind die geprüften Seiten (Anzahl {pages}), denn axe-core prüft keine verborgenen Bereiche.",
            recommendation: "Menüs, Dialoge und eingebettete Inhalte von Hand öffnen und prüfen.",
            title: "Geschlossene Menüs und Dialoge wurden nicht geprüft",
        },
        en: {
            observation:
                "Menus and dialogs that were closed were not tested. The same goes for content inside embedded frames. The scanned pages are affected (count {pages}), because axe-core does not test hidden regions.",
            recommendation: "Open menus, dialogs and embedded content by hand and check them.",
            title: "Closed menus and dialogs were not tested",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-review-manually",
};

export default a11yClosedRegions;
