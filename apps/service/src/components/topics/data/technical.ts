import { msg } from "@lingui/core/macro";

import type { Topic } from "../types";

/** The technical half of the report's "search and technical basics" card; the other half is `search.ts`. It also holds the load-time group. */
export const technical: Topic = {
    dim: msg`Verbindung, E-Mail und Tempo.`,
    faq: () => [
        {
            answer: [
                msg`SPF legt fest, welche Server E-Mails für deine Domain senden dürfen, DMARC, was mit E-Mails geschieht, die weder SPF noch DKIM passend bestehen. Beides gehört zur Domain deiner Website. Als Grundlage nennt der Bericht unter anderem BSI TR-03182 und die RFCs 7208 und 7489.`,
            ],
            question: msg`Warum prüft ein Website-Check E-Mail-Einträge wie SPF und DMARC?`,
        },
        {
            answer: [
                msg`Ein Browser lädt die Startseite und misst unter den Bedingungen eines Mittelklasse-Handys über langsames 4G, wann der größte Inhalt erscheint, ob sich Inhalte verschieben und wie lange Skripte die Seite beschäftigen. Die kostenlose Prüfung misst nur die Startseite.`,
            ],
            question: msg`Wie wird die Ladezeit gemessen?`,
        },
        {
            answer: [
                msg`Die Prüfung liest, welche Sicherheits-Header die Startseite sendet, zum Beispiel HSTS und die Content-Security-Policy. Bei den meisten Headern liest sie nur, ob sie gesetzt sind. Nur beim HSTS-Header mit „preload“ gleicht sie den Wert mit den Anforderungen der Preload-Liste ab. Ein fehlender Header ist ein Hinweis für deinen Hoster oder deine Technik, kein Beweis für eine Lücke.`,
            ],
            question: msg`Was heißt es, wenn Sicherheits-Header fehlen?`,
        },
        {
            answer: [
                msg`Üblich ist ein Schritt, etwa von der Adresse ohne HTTPS direkt zur Seite mit HTTPS. Führt eine Adresse über mehrere Weiterleitungen, meldet eine Regel das als Beobachtung. Als Grundlage nennt der Bericht keine Vorschrift, sondern die übliche Praxis.`,
            ],
            question: msg`Warum meldet der Bericht eine Adresse mit mehreren Weiterleitungen?`,
        },
        {
            answer: [
                msg`Die meisten Regeln sind unabhängig vom System. Einzelne Regeln gelten nur für WordPress, etwa die öffentlich erreichbare Nutzerliste.`,
            ],
            question: msg`Gilt die Prüfung auch für WordPress und andere Systeme?`,
        },
    ],
    facts: () => [
        msg`Die Ladezeit misst die kostenlose Prüfung nur auf der Startseite.`,
        msg`Zur Zahl der Regeln gehören auch solche, die nur bei bestätigten Domains laufen: die zu abrufbaren Dateien und die zu KI-Assistenten.`,
        msg`Die technischen Regeln, die ohne Konto laufen, stützen sich auf kein Gesetz. Als Grundlage nennt der Bericht Spezifikationen, Herstellerangaben oder, wo es nur gängige Praxis ist, eine Konvention.`,
    ],
    formLabel: msg`Technik prüfen`,
    groups: ["ai", "technical", "performance"],
    headDescription: msg`HTTPS und Zertifikat, Sicherheits-Header, E-Mail-Einträge der Domain und die Ladezeit der Startseite: Lanthari prüft die Technik kostenlos und ohne Konto.`,
    headTitle: msg`Website-Technik prüfen: HTTPS, E-Mail, Ladezeit`,
    id: "technical",
    intro: msg`Hier siehst du, was Lanthari an der Verbindung, an Weiterleitungen, Sicherheits-Headern, E-Mail-Einträgen der Domain und der Ladezeit deiner Startseite beobachtet.`,
    linkTitle: msg`Technik prüfen`,
    looksAt: [
        msg`Verbindung: ob die Adresse ohne HTTPS weiterleitet, ob eine HTTPS-Seite Inhalte über HTTP lädt, ob das Zertifikat bald abläuft und ob eine Adresse über mehrere Weiterleitungen führt.`,
        msg`Sicherheitsangaben: ob Sicherheits-Header fehlen und, bei WordPress, ob die Nutzerliste öffentlich ist.`,
        msg`E-Mail der Domain, wenn sie E-Mails empfängt oder das Impressum eine Adresse auf ihr nennt: ob SPF- und DMARC-Einträge vorhanden sind, ob SPF fremde Absender ausschließt und ob DMARC eine Richtlinie zum Abweisen setzt.`,
        msg`Ladezeit der Startseite, gemessen wie auf einem Mittelklasse-Handy über langsames 4G: wann der größte Inhalt erscheint, ob Inhalte beim Laden springen und wie lange Skripte die Seite beschäftigen.`,
        msg`Umfang der Startseite: wie viele Daten und Dateien sie lädt, ob das HTML komprimiert ausgeliefert wird und ob Bilder größer sind als nötig.`,
    ],
    navText: msg`HTTPS und Zertifikat, Sicherheits-Header, E-Mail-Einträge der Domain, Ladezeit der Startseite.`,
    navTitle: msg`Technik`,
    notDone: [
        msg`Sie ist kein Sicherheitstest. Sie liest, was die Startseite und die Domain von außen zeigen, und sucht keine Lücken in deiner Technik. Nur bei bestätigten Domains fragt sie zusätzlich höchstens 12 feste Adressen ab, etwa ob eine Datei .env abrufbar ist.`,
        msg`Nur bei bestätigten Domains prüft sie zusätzlich, was die Website KI-Assistenten zeigt, etwa ob der Text der Startseite ohne Skript lesbar ist, und fragt dafür weitere Adressen ab: llms.txt, die Datei tdmrep.json, die Startseite mit der Anfrage nach Markdown und sechs Dateien für KI-Agenten unter /.well-known/, bei einem Shop zwei weitere. Eine fehlende Datei ist keine Lücke, und ob ein Vorbehalt der Nutzung für KI-Training rechtlich wirksam ist, sagt sie nicht. Höchstens einmal in 30 Tagen ruft sie die Startseite außerdem unter dem Namen der KI-Crawler OAI-SearchBot und PerplexityBot ab und zeigt, wie die Website antwortet; das ist eine Information, kein Befund.`,
        msg`Die Ladezeit ist eine Messung der Startseite im Labor, keine Messung bei echten Besuchern. Sie kann von Werten abweichen, die du anderswo siehst.`,
        msg`Was die Prüfung nicht abrufen konnte, etwa weil ein Server nicht antwortet, nennt der Bericht im Abschnitt „Teilweise geprüft“ mit Grund. Es steht dann nicht unter „In Ordnung“.`,
    ],
    posts: ["so-liest-lanthari-deine-website", "was-ein-website-check-von-aussen-sieht"],
    related: ["search", "cookie-banner"],
    reportShows: [
        msg`Bei Messwerten wie der Ladezeit nennt der Bericht den Wert und die Schwellen, ab denen er als gut oder schlecht gilt.`,
        msg`Bei Sicherheits-Headern nennt er, welche fehlen.`,
        msg`Bei jeder Regel steht, worauf sie sich stützt: eine Spezifikation, eine Herstellerangabe oder eine Konvention. Nur bei den Regeln zu abrufbaren Dateien steht auch die Vorschrift zur Sicherheit der Verarbeitung.`,
    ],
    rules: [
        {
            basis: ["Eine Website mit HTTPS leitet ihre Adresse ohne HTTPS weiter"],
            basisEn: ["A site served over HTTPS redirects its plain HTTP address"],
            de: "Die Adresse ohne HTTPS leitet nicht weiter",
            en: "The address without HTTPS does not redirect",
            id: "technical-http-not-redirected",
        },
        {
            basis: ["W3C Mixed Content (Candidate Recommendation Draft, 23. Februar 2023)"],
            basisEn: ["W3C Mixed Content (Candidate Recommendation Draft, 23 February 2023)"],
            de: "Eine HTTPS-Seite lädt Inhalte über HTTP",
            en: "An HTTPS page loads content over HTTP",
            id: "technical-mixed-content",
        },
        {
            basis: ["Herstellerdokumentation zu HTTP-Sicherheits-Headern"],
            basisEn: ["Vendor documentation on HTTP security headers"],
            de: "Sicherheits-Header fehlen",
            en: "Security headers are missing",
            id: "technical-security-headers-missing",
        },
        { basis: ["BSI TR-03182 E-Mail-Authentifizierung"], basisEn: ["BSI TR-03182 Email Authentication"], de: "Die Domain hat keinen SPF-Eintrag", en: "The domain has no SPF record", id: "technical-spf-missing" },
        {
            basis: ["Üblicher Maßstab für schnelles und langsames Laden einer Seite auf dem Handy, im Labor gemessen"],
            basisEn: ["Customary yardstick for a fast and a slow page load on a phone, measured in a lab"],
            de: "Der größte Inhalt der Seite erscheint spät",
            en: "The largest content of the page appears late",
            id: "performance-lcp-slow",
        },
    ],
    title: msg`Technische Grundlagen prüfen.`,
};
