import type { StepDefinition } from "@/lib/site-check/types";

/** The report's priority-list entries for the accessibility rules. A step appears only when a finding carries its key. */
const a11ySteps: ReadonlyArray<StepDefinition> = [
    {
        key: "a11y-fix-violations",
        text: {
            de: "Die Fehler beheben, die die automatische Prüfung gemeldet hat, zuerst die mit hoher Auswirkung, etwa fehlende Alternativtexte, zu schwache Kontraste und fehlende Sprachangaben.",
            en: "Fix the errors the automated check reported, starting with those of high impact, such as missing alternative texts, weak contrast and missing language attributes.",
        },
        title: { de: "Fehler der automatischen Prüfung beheben", en: "Fix the errors of the automated check" },
    },
    {
        key: "a11y-fix-layout-and-focus",
        text: {
            de: "Die Seite bei 320 Pixeln Breite ohne seitliches Scrollen lesbar machen, dafür sorgen, dass Text bei größeren Textabständen nicht abgeschnitten wird, und den Tastaturfokus so führen, dass er nicht hängen bleibt, zu sehen ist und der Leserichtung folgt.",
            en: "Make the page readable at 320 pixels wide without sideways scrolling, make sure text is not cut off at larger text spacing, and guide keyboard focus so it does not get stuck, can be seen and follows the reading direction.",
        },
        title: { de: "Layout und Tastaturfokus beheben", en: "Fix layout and keyboard focus" },
    },
    {
        key: "a11y-information-page",
        text: {
            de: "Eine Seite mit den Informationen zur Barrierefreiheit der Dienstleistung anlegen oder ergänzen, die zuständige Marktüberwachungsbehörde nennen, sie von jeder Seite aus verlinken und selbst frei von Fehlern halten.",
            en: "Create or complete a page with the accessibility information for the service, name the responsible market-surveillance authority, link it from every page and keep it free of errors itself.",
        },
        title: { de: "Informationen zur Barrierefreiheit bereitstellen", en: "Provide the accessibility information" },
    },
    {
        key: "a11y-overlay-widget",
        text: {
            de: "Die Fehler, die die automatische Prüfung meldet, im Quelltext der Seiten beheben und nicht einem Overlay-Widget überlassen. Ob das Widget zusätzlich bleibt, entscheiden die Betreiber. Ein Widget, das ohne die Kennzeichnung eines Einwilligungswerkzeugs hinter type text/plain verschoben wurde, kann die Prüfung nicht mehr sehen.",
            en: "Fix the errors that the automated check reports in the source of the pages, and do not leave them to an overlay widget. Whether the widget stays as well is for the operators to decide. A widget moved behind type text/plain without the mark of a consent tool can no longer be seen by the check.",
        },
        title: { de: "Fehler im Quelltext beheben statt mit einem Widget", en: "Fix errors in the source, not with a widget" },
    },
    {
        key: "a11y-review-manually",
        text: {
            de: "Die Seiten von Hand prüfen, mit der Tastatur und mit einem Screenreader. Dazu gehören die Ergebnisse, bei denen axe-core eine Person braucht, geschlossene Menüs und Dialoge, Dokumente und die Kriterien ohne automatische Regel.",
            en: "Check the pages by hand, with the keyboard and with a screen reader. That includes the results where axe-core needs a person, closed menus and dialogs, documents, and the criteria that have no automated rule.",
        },
        title: { de: "Von Hand nachprüfen", en: "Check by hand" },
    },
];

export default a11ySteps;
