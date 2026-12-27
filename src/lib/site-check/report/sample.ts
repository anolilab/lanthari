import { truncateQuote } from "@/lib/site-check/message";
import type {
    Basis,
    Finding,
    FindingState,
    Group,
    MessageValues,
    RuleDefinition,
    RuleKind,
    RuleResult,
    Severity,
    StepDefinition,
} from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * A synthetic scan of a made-up site. Nothing in it comes from a real site: the host is a reserved test domain, the
 * rules are written for this file and the sources point to reserved domains. It feeds the unit tests, the route until
 * real rules replace it, and the print check. It has at least one finding of every severity, group and state, one very
 * long URL and one quote at the length limit, so overflow shows up where it would break the layout.
 */

const SAMPLE_SITE = "example.test";

/** Fixed, so the server and the browser render the same date and the tests never depend on today. */
const SAMPLE_SCANNED_ON = "2026-11-27";

const SAMPLE_PAGES_CHECKED = 16;

type Texts = [title: string, observation: string, recommendation: string];

interface Spec {
    basis?: Basis[];
    de: Texts;
    en: Texts;
    group: Group;
    id: string;
    kind?: RuleKind;
    legal?: boolean;
    results: RuleResult[];
    severity: Severity;
    step: string;
}

const sampleRule = ({ basis = [], de, en, group, id, kind = "measured", legal = false, results, severity, step }: Spec): RuleDefinition<undefined> => {
    return {
        basis,
        evaluate: () => results,
        group,
        id,
        kind,
        messages: {
            de: { observation: de[1], recommendation: de[2], title: de[0] },
            en: { observation: en[1], recommendation: en[2], title: en[0] },
        },
        needsLegalReview: legal,
        severity,
        stepKey: step,
    };
};

const result = (values: MessageValues, state: FindingState = "found"): RuleResult => {
    return { state, values };
};

const read = (reference: string, kind: Basis["kind"], url?: string): Basis => {
    return { kind, readOn: "2026-11-20", reference, url };
};

const TDDDG = read("TDDDG § 25 Abs. 1", "statute", "https://law.example/tdddg/25");
const DSGVO = read("DSGVO Art. 13 Abs. 1", "statute", "https://law.example/dsgvo/13");
const DDG = read("DDG § 5 Abs. 1", "statute", "https://law.example/ddg/5");
const BGB = read("BGB § 312j Abs. 3", "statute", "https://law.example/bgb/312j");
const PANGV = read("PAngV § 6", "statute", "https://law.example/pangv/6");
const GUIDE = read("Orientierungshilfe, Rz. 40", "guidance", "https://guidance.example/telemedia");
const WCAG = read("WCAG 2.2, Erfolgskriterium 1.4.3", "guidance", "https://standards.example/wcag/1-4-3");
const SITEMAP = read("Dokumentation zu Sitemaps", "note", "https://docs.example/sitemaps");
const HEADERS = read("Empfehlungen zu Sicherheits-Headern", "note", "https://docs.example/security-headers");
const ONE_H1: Basis = { kind: "convention", reference: "Eine H1 je Seite" };

const LONG_URL =
    "https://shop.example.test/checkout/summary?session=7f3a9c1e5b2d48a6b0c4e9f1a3d5c7e2&utm_source=newsletter&utm_campaign=autumn-sale-2026-extended-offer&ref=partner-network-homepage-banner-top";

const LONG_QUOTE = truncateQuote(
    "Wir setzen Cookies, die nicht zwingend erforderlich sind, ausschließlich nach Ihrer ausdrücklichen Einwilligung ein und geben keine personenbezogenen Daten an Dritte weiter, bevor Sie dem im Cookie-Banner zugestimmt haben. Unsere Partner erhalten bis dahin keinerlei Informationen über Ihren Besuch.",
);

const NOTHING_TO_DO_DE = "Nichts zu ändern.";
const NOTHING_TO_DO_EN = "Nothing to change.";

const sampleRules: ReadonlyArray<RuleDefinition<undefined>> = [
    sampleRule({
        basis: [TDDDG, GUIDE],
        de: [
            "Skripte von Drittanbietern laden vor der Einwilligung",
            "Die Startseite lädt vor jeder Einwilligung {count} Skripte von `{host}`.",
            "Die Skripte erst nach der Einwilligung laden und das Banner so einstellen, dass es sie bis dahin blockiert.",
        ],
        en: [
            "Scripts from third parties load before consent",
            "The home page loads {count} scripts from `{host}` before any consent.",
            "Load the scripts only after consent and set the banner so that it blocks them until then.",
        ],
        group: "consent",
        id: "consent-pre-tracking",
        legal: true,
        results: [result({ count: 4, host: "tracker.example" })],
        severity: "high",
        step: "consent-first",
    }),
    sampleRule({
        basis: [TDDDG],
        de: [
            "Nach „Ablehnen“ wird weiterhin ein Cookie gesetzt",
            "Auch nach „Ablehnen“ setzt die Seite das Cookie `{cookie}` für `{host}`.",
            "Das Cookie nur nach Einwilligung setzen oder entfernen, falls es für den Betrieb nicht nötig ist.",
        ],
        en: [
            "A cookie is still set after “Reject”",
            "Even after “Reject” the site sets the cookie `{cookie}` for `{host}`.",
            "Set the cookie only after consent, or remove it if the site does not need it to work.",
        ],
        group: "consent",
        id: "consent-reject-still-sets",
        legal: true,
        results: [result({ cookie: "_visit_id", host: "tracker.example" })],
        severity: "high",
        step: "consent-first",
    }),
    sampleRule({
        basis: [GUIDE],
        de: [
            "Ablehnen ist schwerer als Zustimmen",
            "Auf der ersten Ebene des Banners steht „{accept}“, zum Ablehnen führt nur „{reject}“.",
            "Eine Schaltfläche zum Ablehnen mit gleichem Gewicht auf die erste Ebene setzen.",
        ],
        en: [
            "Rejecting is harder than accepting",
            "The first layer of the banner offers “{accept}”, and only “{reject}” leads to rejecting.",
            "Put a button for rejecting with the same weight on the first layer.",
        ],
        group: "consent",
        id: "consent-banner-buttons",
        kind: "heuristic",
        legal: true,
        results: [result({ accept: "Alles akzeptieren", reject: "Einstellungen" })],
        severity: "medium",
        step: "consent-first",
    }),
    sampleRule({
        de: [
            "Das Signal Global Privacy Control wurde nicht geprüft",
            "Das Banner wurde nicht erkannt, deshalb blieb offen, ob die Seite das Signal beachtet.",
            "Die Prüfung nach einer Änderung des Banners wiederholen.",
        ],
        en: [
            "The Global Privacy Control signal was not tested",
            "The banner was not recognised, so it stayed open whether the site respects the signal.",
            "Repeat the check after a change to the banner.",
        ],
        group: "consent",
        id: "consent-gpc-signal",
        results: [result({ consentTool: "banner-kit-4", reasonId: "banner-not-recognised" }, "not-tested")],
        severity: "low",
        step: "consent-first",
    }),
    sampleRule({
        de: ["Ein Cookie-Banner erscheint beim ersten Besuch", "Beim ersten Besuch zeigt die Seite ein Cookie-Banner.", NOTHING_TO_DO_DE],
        en: ["A cookie banner appears on the first visit", "On the first visit the site shows a cookie banner.", NOTHING_TO_DO_EN],
        group: "consent",
        id: "consent-banner-present",
        results: [result({}, "ok")],
        severity: "ok",
        step: "consent-first",
    }),
    sampleRule({
        de: ["Die Einwilligung lässt sich widerrufen", "Im Fuß der Seite führt ein Link zu den Cookie-Einstellungen.", NOTHING_TO_DO_DE],
        en: ["Consent can be withdrawn", "A link in the footer leads to the cookie settings.", NOTHING_TO_DO_EN],
        group: "consent",
        id: "consent-withdraw",
        results: [result({}, "ok")],
        severity: "ok",
        step: "consent-first",
    }),

    sampleRule({
        basis: [DSGVO, GUIDE],
        de: [
            "Die Datenschutzerklärung beschreibt weniger, als die Seite tut",
            "Die Datenschutzerklärung unter `{url}` nennt keinen Statistikdienst, die Seite lädt aber {count} davon.",
            "Die Erklärung um alle geladenen Dienste ergänzen oder die Dienste entfernen.",
        ],
        en: [
            "The privacy policy describes less than the site does",
            "The privacy policy at `{url}` names no analytics service, yet the site loads {count} of them.",
            "Add every loaded service to the policy or remove the services.",
        ],
        group: "legal-pages",
        id: "legal-privacy-mismatch",
        kind: "heuristic",
        legal: true,
        results: [result({ count: 3, url: "https://example.test/datenschutz/erklaerung-zur-verarbeitung-personenbezogener-daten-auf-dieser-website" })],
        severity: "high",
        step: "legal-pages",
    }),
    sampleRule({
        basis: [DSGVO],
        de: [
            "Die Datenschutzerklärung verspricht Einwilligung vor allem",
            "Die Erklärung schreibt „{quote}“, doch die Seite lädt vorher Skripte nach.",
            "Den Satz an das tatsächliche Verhalten der Seite anpassen.",
        ],
        en: [
            "The privacy policy promises consent before everything",
            "The policy says “{quote}”, yet the site loads scripts before that.",
            "Adjust the sentence to what the site actually does.",
        ],
        group: "legal-pages",
        id: "legal-privacy-claim",
        kind: "heuristic",
        legal: true,
        results: [result({ quote: LONG_QUOTE })],
        severity: "medium",
        step: "legal-pages",
    }),
    sampleRule({
        basis: [DDG],
        de: [
            "Im Impressum fehlt eine E-Mail-Adresse",
            "Das Impressum unter `{url}` enthält keine E-Mail-Adresse.",
            "Eine E-Mail-Adresse zur direkten Kontaktaufnahme ergänzen.",
        ],
        en: ["The imprint has no email address", "The imprint at `{url}` contains no email address.", "Add an email address for direct contact."],
        group: "legal-pages",
        id: "legal-imprint-email",
        legal: true,
        results: [result({ url: "https://example.test/impressum" })],
        severity: "medium",
        step: "legal-pages",
    }),
    sampleRule({
        basis: [BGB],
        de: [
            "Eine Widerrufsbelehrung wurde nicht gefunden",
            "Die Textsuche auf {count} Seiten fand keine Widerrufsbelehrung.",
            "Prüfen, ob die Belehrung unter anderer Bezeichnung steht, und sie sonst ergänzen.",
        ],
        en: [
            "No withdrawal notice was found",
            "The text search on {count} pages found no withdrawal notice.",
            "Check whether the notice sits under another name, and add it if not.",
        ],
        group: "legal-pages",
        id: "legal-withdrawal-notice",
        kind: "heuristic",
        legal: true,
        results: [result({ count: 16 }, "not-found-by-text-search")],
        severity: "low",
        step: "legal-pages",
    }),
    sampleRule({
        basis: [DSGVO],
        de: [
            "Gibt es Verträge mit den eingebundenen Diensten?",
            "Die Seite bindet {count} externe Dienste ein, die Daten im Auftrag verarbeiten können.",
            "Prüfen, ob mit jedem Dienst ein Vertrag zur Auftragsverarbeitung besteht.",
        ],
        en: [
            "Are there contracts with the embedded services?",
            "The site embeds {count} external services that may process data on its behalf.",
            "Check whether a data processing agreement exists with each service.",
        ],
        group: "legal-pages",
        id: "legal-processor-contracts",
        kind: "owner-question",
        legal: true,
        results: [result({ count: 5 }, "owner-question")],
        severity: "low",
        step: "legal-pages",
    }),
    sampleRule({
        de: ["Das Impressum ist von jeder Seite verlinkt", "Alle {count} geprüften Seiten verlinken ein Impressum.", NOTHING_TO_DO_DE],
        en: ["The imprint is linked from every page", "All {count} checked pages link to an imprint.", NOTHING_TO_DO_EN],
        group: "legal-pages",
        id: "legal-imprint-linked",
        results: [result({ count: 16 }, "ok")],
        severity: "ok",
        step: "legal-pages",
    }),

    sampleRule({
        basis: [WCAG],
        de: [
            "Text mit zu geringem Kontrast",
            "Auf `{url}` unterschreiten {count} Textstellen das Kontrastverhältnis von 4,5 zu 1.",
            "Textfarbe oder Hintergrund so ändern, dass das Verhältnis mindestens 4,5 zu 1 beträgt.",
        ],
        en: [
            "Text with too little contrast",
            "On `{url}`, {count} pieces of text fall below the contrast ratio of 4.5 to 1.",
            "Change the text colour or the background so that the ratio is at least 4.5 to 1.",
        ],
        group: "accessibility",
        id: "a11y-contrast",
        results: [result({ count: 12, url: "https://example.test/" })],
        severity: "medium",
        step: "accessibility-basics",
    }),
    sampleRule({
        basis: [read("WCAG 2.2, Erfolgskriterium 1.1.1", "guidance", "https://standards.example/wcag/1-1-1")],
        de: [
            "Bilder ohne Alternativtext",
            "Auf `{url}` haben {count} Bilder kein Attribut `alt`.",
            "Jedem inhaltlichen Bild einen kurzen Alternativtext geben und reine Dekoration mit leerem `alt` kennzeichnen.",
        ],
        en: [
            "Images without alternative text",
            "On `{url}`, {count} images have no `alt` attribute.",
            "Give every meaningful image a short alternative text and mark pure decoration with an empty `alt`.",
        ],
        group: "accessibility",
        id: "a11y-image-alt",
        results: [result({ count: 7, url: "https://example.test/" }), result({ count: 3, url: "https://example.test/ueber-uns" })],
        severity: "medium",
        step: "accessibility-basics",
    }),
    sampleRule({
        basis: [read("WCAG 2.2, Erfolgskriterium 3.3.2", "guidance", "https://standards.example/wcag/3-3-2")],
        de: [
            "Formularfelder ohne Beschriftung",
            "Im Formular auf `{url}` fehlt bei {count} Feldern eine zugeordnete Beschriftung.",
            "Jedes Feld mit einem `label`-Element verknüpfen.",
        ],
        en: ["Form fields without a label", "In the form on `{url}`, {count} fields have no associated label.", "Connect every field to a `label` element."],
        group: "accessibility",
        id: "a11y-form-labels",
        results: [result({ count: 2, url: "https://example.test/kontakt" })],
        severity: "low",
        step: "accessibility-basics",
    }),
    sampleRule({
        de: ["Die Sprache der Seite ist angegeben", "Das Wurzelelement trägt das Attribut `lang` mit dem Wert `{lang}`.", NOTHING_TO_DO_DE],
        en: ["The language of the page is set", "The root element carries the attribute `lang` with the value `{lang}`.", NOTHING_TO_DO_EN],
        group: "accessibility",
        id: "a11y-language",
        results: [result({ lang: "de" }, "ok")],
        severity: "ok",
        step: "accessibility-basics",
    }),
    sampleRule({
        de: ["Untertitel für Videos", "Auf den geprüften Seiten kommt kein Video vor, deshalb entfällt die Prüfung der Untertitel.", NOTHING_TO_DO_DE],
        en: ["Captions for videos", "None of the checked pages has a video, so the check of captions does not apply.", NOTHING_TO_DO_EN],
        group: "accessibility",
        id: "a11y-captions",
        results: [result({}, "not-applicable")],
        severity: "low",
        step: "accessibility-basics",
    }),

    sampleRule({
        basis: [PANGV],
        de: [
            "Im Warenkorb fehlt der Hinweis auf Versandkosten",
            "Auf `{url}` steht neben dem Gesamtpreis kein Hinweis auf Versandkosten.",
            "Neben dem Preis angeben, ob Versandkosten anfallen, und ihre Höhe nennen oder auf eine Übersicht verlinken.",
        ],
        en: [
            "The cart does not mention shipping costs",
            "On `{url}`, there is no note about shipping costs next to the total price.",
            "State next to the price whether shipping costs apply, and give their amount or link to an overview.",
        ],
        group: "shop",
        id: "shop-shipping-note",
        kind: "heuristic",
        legal: true,
        results: [result({ url: LONG_URL })],
        severity: "high",
        step: "checkout-info",
    }),
    sampleRule({
        basis: [BGB],
        de: [
            "Die Bestell-Schaltfläche nennt die Zahlungspflicht nicht",
            "Die letzte Schaltfläche vor der Bestellung trägt die Beschriftung „{label}“.",
            "Die Beschriftung auf „Zahlungspflichtig bestellen“ ändern oder eine gleich eindeutige Formulierung wählen.",
        ],
        en: [
            "The order button does not state the obligation to pay",
            "The last button before the order carries the label “{label}”.",
            "Change the label to “Order with obligation to pay” or choose an equally clear wording.",
        ],
        group: "shop",
        id: "shop-button-label",
        legal: true,
        results: [result({ label: "Weiter" })],
        severity: "medium",
        step: "checkout-info",
    }),
    sampleRule({
        de: ["Der Bestellablauf läuft über HTTPS", "Alle {count} geprüften Seiten des Bestellablaufs nutzen HTTPS.", NOTHING_TO_DO_DE],
        en: ["The checkout runs over HTTPS", "All {count} checked pages of the checkout use HTTPS.", NOTHING_TO_DO_EN],
        group: "shop",
        id: "shop-https",
        results: [result({ count: 4 }, "ok")],
        severity: "ok",
        step: "checkout-info",
    }),
    sampleRule({
        de: [
            "Der Bestellablauf wurde nicht durchgespielt",
            "Das Durchspielen des Ablaufs bis zur Zahlung ist nur mit Nachweis der Inhaberschaft möglich, deshalb blieb er ungeprüft.",
            "Die Prüfung mit Nachweis der Inhaberschaft wiederholen.",
        ],
        en: [
            "The checkout was not played through",
            "Playing the flow through to payment is only possible with proof of ownership, so it stayed unchecked.",
            "Repeat the check with proof of ownership.",
        ],
        group: "shop",
        id: "shop-checkout-flow",
        results: [result({}, "not-tested")],
        severity: "low",
        step: "checkout-info",
    }),

    sampleRule({
        basis: [read("Empfehlungen zu Seitentiteln", "guidance", "https://docs.example/titles")],
        de: ["Eine Seite hat keinen Titel", "Die Seite `{url}` hat kein Element `title`.", "Einen eindeutigen Titel von höchstens 60 Zeichen setzen."],
        en: ["A page has no title", "The page `{url}` has no `title` element.", "Set a unique title of at most 60 characters."],
        group: "seo",
        id: "seo-title-missing",
        results: [result({ url: "https://example.test/angebot" })],
        severity: "high",
        step: "seo-metadata",
    }),
    sampleRule({
        basis: [ONE_H1],
        de: [
            "Eine Seite hat nicht genau eine H1-Überschrift",
            "`{url}` hat {count} H1-Elemente. Jede Seite sollte genau eine haben.",
            "Eine H1 verwenden und Wiederholungen nur per CSS ausblenden, falls sie noch gebraucht werden.",
        ],
        en: [
            "A page does not have exactly one h1 heading",
            "`{url}` has {count} h1 elements. Every page should have exactly one.",
            "Use one h1 and hide repeats with CSS only if they are still needed.",
        ],
        group: "seo",
        id: "seo-h1-count",
        results: [result({ count: 0, url: "https://example.test/kontakt" }), result({ count: 3, url: "https://example.test/blog/" })],
        severity: "medium",
        step: "seo-metadata",
    }),
    sampleRule({
        basis: [read("Empfehlungen zu Meta-Beschreibungen", "guidance", "https://docs.example/descriptions")],
        de: [
            "Die Meta-Beschreibung ist zu lang",
            "Die Beschreibung auf `{url}` hat {count} Zeichen, Suchmaschinen zeigen meist nur etwa 155.",
            "Die Beschreibung auf höchstens 155 Zeichen kürzen.",
        ],
        en: [
            "The meta description is too long",
            "The description on `{url}` has {count} characters, and search engines usually show about 155.",
            "Shorten the description to at most 155 characters.",
        ],
        group: "seo",
        id: "seo-description-length",
        results: [result({ count: 238, url: "https://example.test/" })],
        severity: "low",
        step: "seo-metadata",
    }),
    sampleRule({
        basis: [read("Empfehlungen zu kanonischen Adressen", "guidance", "https://docs.example/canonical")],
        de: ["Der kanonische Link fehlt", "Auf `{url}` fehlt ein kanonischer Link.", "Einen kanonischen Link auf die bevorzugte Adresse setzen."],
        en: ["The canonical link is missing", "On `{url}`, a canonical link is missing.", "Set a canonical link to the preferred address."],
        group: "seo",
        id: "seo-canonical",
        results: [result({ url: "https://example.test/blog/" })],
        severity: "low",
        step: "seo-metadata",
    }),
    sampleRule({
        basis: [SITEMAP],
        de: ["Eine Sitemap ist erreichbar", "Die Sitemap unter `{url}` listet {count} Adressen.", NOTHING_TO_DO_DE],
        en: ["A sitemap is available", "The sitemap at `{url}` lists {count} addresses.", NOTHING_TO_DO_EN],
        group: "seo",
        id: "seo-sitemap-present",
        results: [result({ count: 14, url: "https://example.test/sitemap.xml" }, "ok")],
        severity: "ok",
        step: "seo-metadata",
    }),
    sampleRule({
        de: ["Die Seite hat einen Viewport-Eintrag", "Das Meta-Element `viewport` ist gesetzt.", NOTHING_TO_DO_DE],
        en: ["The page has a viewport entry", "The meta element `viewport` is set.", NOTHING_TO_DO_EN],
        group: "seo",
        id: "seo-viewport",
        results: [result({}, "ok")],
        severity: "ok",
        step: "seo-metadata",
    }),

    sampleRule({
        basis: [SITEMAP],
        de: [
            "Die Sitemap listet Adressen, die nicht existieren",
            "Die Sitemap enthält {count} Adressen, die mit dem Status 404 antworten.",
            "Die Adressen aus der Sitemap entfernen oder die Seiten wiederherstellen.",
        ],
        en: [
            "The sitemap lists addresses that do not exist",
            "The sitemap contains {count} addresses that answer with the status 404.",
            "Remove the addresses from the sitemap or restore the pages.",
        ],
        group: "technical",
        id: "tech-sitemap-404",
        results: [result({ count: 2 })],
        severity: "high",
        step: "technical-hygiene",
    }),
    sampleRule({
        basis: [SITEMAP],
        de: [
            "Testseiten sind für Suchmaschinen freigegeben",
            "Die Seite `{url}` ist indexierbar und steht in der Sitemap.",
            "Die Seite löschen oder mit `noindex` versehen und aus der Sitemap nehmen.",
        ],
        en: [
            "Test pages are open to search engines",
            "The page `{url}` can be indexed and is listed in the sitemap.",
            "Delete the page or mark it `noindex`, and remove it from the sitemap.",
        ],
        group: "technical",
        id: "tech-test-pages",
        results: [result({ url: "https://example.test/test-seite" })],
        severity: "high",
        step: "technical-hygiene",
    }),
    sampleRule({
        de: [
            "Eine Weiterleitung führt über mehrere Stationen",
            "`{url}` leitet über {count} Stationen auf die Zieladresse weiter.",
            "Direkt auf die Zieladresse weiterleiten.",
        ],
        en: [
            "A redirect passes through several hops",
            "`{url}` redirects to the target address through {count} hops.",
            "Redirect straight to the target address.",
        ],
        group: "technical",
        id: "tech-redirect-chain",
        results: [result({ count: 3, url: "https://example.test/alt" })],
        severity: "medium",
        step: "technical-hygiene",
    }),
    sampleRule({
        basis: [HEADERS],
        de: ["Ein Sicherheits-Header fehlt", "Die Antwort von `{url}` enthält den Header `{header}` nicht.", "Den Header in der Serverkonfiguration setzen."],
        en: [
            "A security header is missing",
            "The response from `{url}` does not contain the header `{header}`.",
            "Set the header in the server configuration.",
        ],
        group: "technical",
        id: "tech-security-headers",
        results: [
            result({ header: "Content-Security-Policy", url: "https://example.test/" }),
            result({ header: "X-Content-Type-Options", url: "https://example.test/" }),
        ],
        severity: "low",
        step: "technical-hygiene",
    }),
    sampleRule({
        de: [
            "Statische Dateien ohne Cache-Hinweis",
            "{count} Dateien unter `{host}` haben keinen Header `Cache-Control`.",
            "Für Bilder, Schriften und Skripte eine lange Cache-Dauer setzen.",
        ],
        en: [
            "Static files without a cache hint",
            "{count} files under `{host}` have no `Cache-Control` header.",
            "Set a long cache duration for images, fonts and scripts.",
        ],
        group: "technical",
        id: "tech-cache-control",
        results: [result({ count: 9, host: "cdn.example.test" })],
        severity: "low",
        step: "technical-hygiene",
    }),
    sampleRule({
        de: ["Alle Adressen leiten auf HTTPS weiter", "Alle {count} geprüften Adressen leiten von HTTP auf HTTPS weiter.", NOTHING_TO_DO_DE],
        en: ["All addresses redirect to HTTPS", "All {count} checked addresses redirect from HTTP to HTTPS.", NOTHING_TO_DO_EN],
        group: "technical",
        id: "tech-https-redirect",
        results: [result({ count: 16 }, "ok")],
        severity: "ok",
        step: "technical-hygiene",
    }),
    sampleRule({
        de: ["Textdateien werden komprimiert ausgeliefert", "Die geprüften HTML-, CSS- und Skriptdateien kommen komprimiert an.", NOTHING_TO_DO_DE],
        en: ["Text files are delivered compressed", "The checked HTML, CSS and script files arrive compressed.", NOTHING_TO_DO_EN],
        group: "technical",
        id: "tech-compression",
        results: [result({}, "ok")],
        severity: "ok",
        step: "technical-hygiene",
    }),
    sampleRule({
        de: ["Sprachvarianten der Seite", "Die Seite hat nur eine Sprache, deshalb entfällt die Prüfung der Sprachvarianten.", NOTHING_TO_DO_DE],
        en: ["Language variants of the page", "The site has only one language, so the check of language variants does not apply.", NOTHING_TO_DO_EN],
        group: "technical",
        id: "tech-hreflang",
        results: [result({}, "not-applicable")],
        severity: "low",
        step: "technical-hygiene",
    }),
];

/** The priority list for the sample scan, written for it. The real list lives in `steps.ts`. */
const sampleSteps: ReadonlyArray<StepDefinition> = [
    {
        key: "consent-first",
        text: {
            de: "Skripte und Cookies, die eine Einwilligung brauchen, erst nach der Zustimmung laden und „Ablehnen“ so umsetzen, dass nichts nachgeladen wird.",
            en: "Load scripts and cookies that need consent only after the visitor agrees, and make “Reject” stop everything from loading.",
        },
        title: { de: "Tracking erst nach der Einwilligung laden", en: "Load tracking only after consent" },
    },
    {
        key: "legal-pages",
        text: {
            de: "Die Datenschutzerklärung an das tatsächliche Verhalten der Seite anpassen und fehlende Pflichtangaben im Impressum und in den Belehrungen ergänzen.",
            en: "Match the privacy policy to what the site actually does and add the missing details to the imprint and the notices.",
        },
        title: { de: "Datenschutzerklärung und Impressum angleichen", en: "Align privacy policy and imprint" },
    },
    {
        key: "checkout-info",
        text: {
            de: "Versandkosten neben dem Preis nennen und die Bestell-Schaltfläche eindeutig beschriften.",
            en: "State shipping costs next to the price and label the order button clearly.",
        },
        title: { de: "Pflichtangaben im Bestellablauf ergänzen", en: "Complete the required details in the checkout" },
    },
    {
        key: "accessibility-basics",
        text: {
            de: "Kontraste erhöhen, Bildern Alternativtexte geben und Formularfelder beschriften.",
            en: "Raise contrast, give images alternative text and label form fields.",
        },
        title: { de: "Kontraste und Beschriftungen beheben", en: "Fix contrast and labels" },
    },
    {
        key: "seo-metadata",
        text: {
            de: "Fehlende Titel setzen, Überschriften ordnen und zu lange Beschreibungen kürzen.",
            en: "Set missing titles, put headings in order and shorten long descriptions.",
        },
        title: { de: "Angaben in Suchergebnissen korrigieren", en: "Fix what search results show" },
    },
    {
        key: "technical-hygiene",
        text: {
            de: "Fehlerseiten und Testseiten aus der Sitemap nehmen, Weiterleitungen verkürzen und fehlende Header setzen.",
            en: "Take error pages and test pages out of the sitemap, shorten redirects and set the missing headers.",
        },
        title: { de: "Sitemap und Weiterleitungen aufräumen", en: "Tidy up the sitemap and redirects" },
    },
];

const sampleFindings: Finding[] = runRules(sampleRules, undefined);

export { SAMPLE_PAGES_CHECKED, SAMPLE_SCANNED_ON, SAMPLE_SITE, sampleFindings, sampleRules, sampleSteps };
