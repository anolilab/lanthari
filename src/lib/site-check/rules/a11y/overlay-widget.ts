import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import type { Basis, RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A01, part 9: the site loads the widget of a vendor of accessibility overlays. This is an observation, with no verdict and no statute: no law forbids an
 * overlay, and the rule does not say the site is inaccessible or that the widget does harm. It says what was seen, and what the sources it cites
 * say about overlays. The sources are the statements named in `basis` (the Bundesfachstelle Barrierefreiheit, the European Disability Forum with the
 * International Association of Accessibility Professionals, the joint assessment of the monitoring bodies for public bodies' websites) and the Overlay
 * Fact Sheet that lists the vendors' products. The vendors are in `a11y/overlay.ts`, with the page of each that names its host.
 *
 * What the check sees: the vendor's script or frame address in a page it read, in an inline script that builds the address, and the hosts the browser saw
 * on the start page before any click. A widget that is loaded only after a consent choice is not seen, so a site without a finding is not a site without a
 * widget: the text says so. Nothing is reported when no widget is seen and the start page was read. When the start page was not read, the result is not tested.
 * The vendor is the one code span, so the finding's key is the rule and the vendor: it does not move with the page a sample found it on.
 */

const READ_ON = "2026-12-21";

const OVERLAY_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: READ_ON,
        reference: "Bundesfachstelle Barrierefreiheit, E-Commerce: Wissen zum BFSG, Abschnitt Kein Einsatz von Overlay-Tools",
        referenceEn:
            "Bundesfachstelle Barrierefreiheit (the federal accessibility agency), e-commerce: knowledge on the BFSG, section on not using overlay tools",
        url: "https://www.bundesfachstelle-barrierefreiheit.de/DE/Fachwissen/Produkte-und-Dienstleistungen/Barrierefreiheitsstaerkungsgesetz/E-Commerce/online-shops_node.html",
    },
    {
        kind: "guidance",
        readOn: READ_ON,
        reference:
            "European Disability Forum und International Association of Accessibility Professionals, gemeinsame Erklärung zu Accessibility Overlays, 17.05.2023",
        referenceEn:
            "European Disability Forum and International Association of Accessibility Professionals, joint statement on accessibility overlays, 17 May 2023",
        url: "https://www.edf-feph.org/publications/joint-statement-on-accessibility-overlays/",
    },
    {
        kind: "guidance",
        readOn: READ_ON,
        reference:
            "Überwachungsstellen des Bundes und der Länder für die Barrierefreiheit von Informationstechnik, gemeinsame Einschätzung zu Overlay-Tools (für Webauftritte öffentlicher Stellen), Stand März 2025",
        referenceEn:
            "Monitoring bodies of the federal government and the states for the accessibility of information technology, joint assessment of overlay tools (for the websites of public bodies), as of March 2025",
        url: "https://www.bfit-bund.de/DE/Publikation/einschaetzung-overlaytools.html",
    },
    {
        kind: "guidance",
        readOn: READ_ON,
        reference: "Overlay Fact Sheet, Liste der Overlay-Produkte (Erklärung von Fachleuten für Barrierefreiheit, keine Behörde)",
        referenceEn: "Overlay Fact Sheet, list of overlay products (a statement by accessibility practitioners, not an authority)",
        url: "https://overlayfactsheet.com/en/",
    },
];

/** A page address in plain text of the observation: a backtick in it would open a code span and make it part of the finding's key. */
const inPlainText = (text: string): string => text.replaceAll("`", "'");

const a11yOverlayWidget: RuleDefinition<AccessibilityScan> = {
    basis: OVERLAY_BASIS,
    evaluate: ({ overlays, overlaysGap }): RuleResult[] => {
        if (overlays !== undefined && overlays.length > 0) {
            return overlays.map(({ url, vendor }) => {
                return { state: "found", values: { url: inPlainText(url), vendor } };
            });
        }

        // Nothing found proves nothing when the start page could not be read: the widget may be on it.
        return overlaysGap === undefined ? [] : [{ state: "not-tested", values: { count: 1, reason: overlaysGap.reason, url: overlaysGap.url } }];
    },
    fix: {
        change: {
            de: "Die Fehler, die die automatische Prüfung meldet, im HTML, CSS und in den Skripten der Seite beheben und das Widget nicht an ihre Stelle setzen. Ob das Widget zusätzlich bleibt, entscheiden die Betreiber, am besten nach einem Test mit der Hilfstechnik, die Menschen mit Behinderungen nutzen, bei dem sich zeigt, ob das Widget stört.",
            en: "Fix the errors that the automated check reports in the HTML, CSS and scripts of the page, and do not let the widget take their place. Whether the widget stays as well is for the operators to decide, best after a test with the assistive technology that people with disabilities use, which shows whether the widget gets in the way.",
        },
        location: "html",
        verify: {
            de: "Die Fehler der automatischen Prüfung sind im Quelltext der Seite behoben, und die Seite lässt sich auch ohne das Widget mit Tastatur und Screenreader bedienen.",
            en: "The errors of the automated check are fixed in the source of the page, and the page can be used with keyboard and screen reader without the widget as well.",
        },
    },
    group: "accessibility",
    id: "a11y-overlay-widget",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf {url} wurde die Adresse eines Widgets von `{vendor}` gefunden, in einem Skript oder Frame der Seite oder unter den Hosts, die der Browser vor jedem Klick gesehen hat. Das Overlay Fact Sheet zählt das Produkt zu den Overlay-Tools. Die Prüfung sieht nur die Adresse, nicht, ob das Widget läuft und was es auf der Seite ändert. Ein Skript, das ein Einwilligungswerkzeug mit seiner Kennzeichnung zurückhält, zählt als gefunden, weil die Website das Widget nutzt, auch wenn es erst nach einer Einwilligung geladen wird und die Prüfung vor dem Klick es dann nicht sieht. Ein Widget, das ohne eine solche Kennzeichnung erst nach einer Einwilligung geladen wird oder dessen Adresse ein Skript aus Teilen zusammensetzt, sieht die Prüfung nicht. Dass auf einer Seite kein Widget gefunden wird, heißt also nicht, dass keines geladen wird. Die Bundesfachstelle Barrierefreiheit schreibt, Overlay-Tools könnten einen Webauftritt nicht vollumfänglich barrierefrei machen. Das European Disability Forum und die International Association of Accessibility Professionals schreiben, Overlays machten eine Website nicht barrierefrei und seien kein Ersatz dafür, die Website selbst zu korrigieren. Das ist keine Aussage über diese Website, sondern darüber, was ein Widget leisten kann.",
            recommendation:
                "Die Fehler, die die automatische Prüfung der Seiten meldet, im Quelltext beheben und nicht dem Widget überlassen. Ob das Widget zusätzlich bleibt, entscheiden die Betreiber.",
            title: "Ein Overlay-Widget für Barrierefreiheit wurde gefunden",
        },
        en: {
            observation:
                "The address of a widget from `{vendor}` was found on {url}, in a script or frame of the page or among the hosts the browser saw before any click. The Overlay Fact Sheet counts the product among overlay tools. The check sees only the address, not whether the widget runs or what it changes on the page. A script that a consent tool holds back, with the tool's mark, counts as found because the site uses the widget, even when it is loaded only after a consent choice and the check before the click then does not see it. The check does not see a widget that is loaded only after a consent choice without such a mark, or from an address that a script puts together in pieces, so finding none on a page does not mean that no widget is loaded. The Bundesfachstelle Barrierefreiheit writes that overlay tools cannot make a website fully accessible. The European Disability Forum and the International Association of Accessibility Professionals write that overlays do not make a website accessible and are not a substitute for fixing the website itself. This is no statement about this website, but about what a widget can do.",
            recommendation:
                "Fix the errors that the automated check of the pages reports in the source, and do not leave them to the widget. Whether the widget stays as well is for the operators to decide.",
            title: "An accessibility overlay widget was found",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "a11y-overlay-widget",
};

export default a11yOverlayWidget;
