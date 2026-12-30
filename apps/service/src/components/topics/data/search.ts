import { msg } from "@lingui/core/macro";

import { planById } from "../../../../lunora/plans";
import type { Topic } from "../types";

/** Pages besides the start page, the navigation and the legal pages that the free check reads. */
const pages = planById("free").limits.pagesPerCheck;

/** The search half of the report's "search and technical basics" card; the other half is `technical.ts`. */
export const search: Topic = {
    dim: msg`Titel, Sitemap, Sprachangaben.`,
    faq: () => [
        {
            answer: [
                msg`Das kann keine Prüfung zusagen. Der Bericht beschreibt, was an Titeln, Beschreibungen, Sitemap und Sprachangaben auffällt und worauf sich die Regel stützt. Wie eine Suchmaschine deine Seite einordnet, siehst du dort nicht.`,
            ],
            question: msg`Verbessert sich meine Position in der Suche, wenn ich eine Meldung behebe?`,
        },
        {
            answer: [
                msg`Eine Seite, die du in der Sitemap nennst und zugleich von der Suche ausschließt, widerspricht sich. Eine Regel meldet das als Beobachtung, damit du entscheidest, was gelten soll.`,
            ],
            question: msg`Warum steht eine Seite mit „noindex“ in der Meldung zur Sitemap?`,
        },
        {
            answer: [
                msg`Hat deine Website mehrere Sprachfassungen, nennen sie sich über Sprachangaben im Kopf der Seite gegenseitig. Eine Regel meldet, wenn eine genannte Fassung nicht zurückverweist, denn dann ignoriert Google die Angaben beider Seiten. Nur Seiten, die die Prüfung gelesen hat, kann sie vergleichen.`,
            ],
            question: msg`Was heißt es, wenn eine Sprachfassung „nicht zurückverweist“?`,
        },
        {
            answer: [
                msg`Strukturierte Daten sind Angaben im Quelltext, die einer Suchmaschine sagen, was eine Seite beschreibt, etwa ein Unternehmen oder ein Produkt. Der Bericht meldet, wenn ein Block kein gültiges JSON ist oder ein Eintrag keinen Typ nennt. Ob Google daraus ein Rich Result macht, entscheidet Google.`,
            ],
            question: msg`Was prüft die Prüfung an strukturierten Daten?`,
        },
        {
            answer: [
                msg`Fehlt sie, wählt die Suchmaschine selbst einen Ausschnitt aus dem Text der Seite. Eine Regel meldet das als Beobachtung und stützt sich auf die Dokumentation der Suchmaschinen zu Ausschnitten. Ob dir der gewählte Ausschnitt reicht, entscheidest du.`,
            ],
            question: msg`Warum meldet der Bericht eine fehlende Meta-Beschreibung?`,
        },
    ],
    facts: () => [
        msg`Titel, Beschreibungen, Überschriften und Sprachangaben liest die Prüfung auf der Startseite, in der Navigation, auf den rechtlichen Seiten und auf bis zu ${pages} weiteren Seiten.`,
        msg`Die Regeln zur Suche stützen sich auf kein Gesetz. Als Grundlage nennt der Bericht die Dokumentation von Suchmaschinen, Crawler-Betreibern und Standards oder, wo es nur gängige Praxis ist, eine Konvention.`,
    ],
    formLabel: msg`Suche prüfen`,
    groups: ["seo"],
    headDescription: msg`Titel, Überschriften, Sitemap, Sprachangaben und strukturierte Daten: Lanthari prüft kostenlos und ohne Konto, was eine Suchmaschine auf deinen Seiten findet.`,
    headTitle: msg`Auffindbarkeit der Website in der Suche prüfen`,
    id: "search",
    intro: msg`Hier siehst du, was Lanthari an Titeln, Beschreibungen, Überschriften, Sitemap, Sprachangaben und strukturierten Daten deiner Seiten beobachtet.`,
    linkTitle: msg`Suche prüfen`,
    looksAt: [
        msg`Titel und Beschreibung jeder gelesenen Seite: ob sie fehlen, ob mehrere Seiten dieselben haben, ob eine Beschreibung ungewöhnlich lang ist und ob ein Titel nur den Namen der Website enthält.`,
        msg`Überschriften und Adressen: eine H1 je Seite, die kanonische Adresse und ob sie auf eine andere Domain zeigt.`,
        msg`Sprachangaben: die Sprache der Seite und die Verweise zwischen Sprachfassungen, ob sie zurückverweisen und gültige Codes nennen.`,
        msg`Sitemap und robots.txt: ob die Sitemap Adressen nennt, die nicht erreichbar sind oder weiterleiten, ob eine Seite mit noindex darin steht, ob Seiten aus der Navigation fehlen und ob eine nicht vorhandene Adresse mit 404 antwortet.`,
        msg`Strukturierte Daten und geteilte Links: ob die Daten lesbar und vollständig sind, ob eine Produktseite Produktdaten hat, ob geteilte Links ein Bild zeigen und ob die Website ein Favicon hat.`,
    ],
    navText: msg`Titel und Beschreibungen, Überschriften, Sitemap, Sprachangaben und strukturierte Daten.`,
    navTitle: msg`Suche`,
    notDone: [
        msg`Sie sagt nicht voraus, wo deine Seite in der Suche steht, und kennt keine Suchbegriffe, Positionen oder Besucherzahlen.`,
        msg`Eine Beobachtung zu Titeln, Beschreibungen oder Sprachangaben gilt für die Seiten, die die Prüfung gelesen hat, nicht für jede Unterseite.`,
        msg`Die Prüfung der Links auf Erreichbarkeit läuft nur bei Websites mit Konto, nicht in der kostenlosen einmaligen Prüfung.`,
    ],
    posts: ["ki-crawler-robots-txt", "so-liest-lanthari-deine-website", "was-ein-website-check-von-aussen-sieht"],
    related: ["technical", "cookie-banner"],
    reportShows: [
        msg`Bei Regeln zu Titeln, Beschreibungen und Sprachangaben nennt der Bericht die betroffenen Seiten, damit du sie einzeln ansehen kannst.`,
        msg`Bei der Sitemap nennt er die Adressen, die nicht erreichbar sind oder weiterleiten.`,
        msg`Bei jeder Regel steht, worauf sie sich stützt: die Dokumentation einer Suchmaschine, eines Crawler-Betreibers oder eines Standards oder eine Konvention, keine Vorschrift.`,
    ],
    rules: [
        {
            basis: ["Dokumentation der Suchmaschinen zu Titeln"],
            basisEn: ["Search engine documentation on titles"],
            de: "Eine Seite hat keinen Titel",
            en: "A page has no title",
            id: "seo-title-missing",
        },
        { basis: ["Eine H1 je Seite"], basisEn: ["One h1 per page"], de: "Eine Seite hat nicht genau eine H1-Überschrift", en: "A page does not have exactly one h1 heading", id: "seo-h1-count" },
        {
            basis: ["Dokumentation der Suchmaschinen zu noindex und Sitemaps"],
            basisEn: ["Search engine documentation on noindex and sitemaps"],
            de: "Eine Seite mit noindex steht in der Sitemap",
            en: "A noindex page is listed in the sitemap",
            id: "seo-noindex-in-sitemap",
        },
        {
            basis: ["Dokumentation zu Sitemaps"],
            basisEn: ["Sitemaps documentation"],
            de: "Die Sitemap nennt Seiten, die nicht erreichbar sind oder weiterleiten",
            en: "The sitemap lists pages that are gone or redirect",
            id: "seo-sitemap-broken-urls",
        },
        {
            basis: ["Google Search Central, lokalisierte Versionen einer Seite"],
            basisEn: ["Search Central, localized versions of a page"],
            de: "Eine Sprachfassung verweist nicht zurück",
            en: "A language version does not link back",
            id: "seo-hreflang-no-return",
        },
        {
            basis: ["Google Search Central, Einführung in strukturierte Daten"],
            basisEn: ["Search Central, introduction to structured data"],
            de: "Strukturierte Daten einer Seite sind fehlerhaft",
            en: "A page's structured data is faulty",
            id: "seo-structured-data-invalid",
        },
    ],
    title: msg`Auffindbarkeit in der Suche prüfen.`,
};
