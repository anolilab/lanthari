import { msg } from "@lingui/core/macro";

import { CARD_GROUPS } from "~/lib/rule-counts";

import type { Topic } from "../types";

export const cookieBanner: Topic = {
    dim: msg`Was die Seite tut, bevor jemand wählt.`,
    faq: () => [
        {
            answer: [
                msg`Die Prüfung öffnet die Startseite frisch, ohne im Banner etwas zu wählen. Was dann schon auf dem Gerät liegt oder an fremde Server geht, steht im Bericht als Beobachtung vor dem Klick. Ob dafür eine Einwilligung nötig ist, entscheidet die Prüfung nicht.`,
            ],
            question: msg`Was heißt „vor jedem Klick“?`,
        },
        {
            answer: [
                msg`Dass ein Banner da ist, sagt nicht, was die Seite im Hintergrund lädt. Die Prüfung vergleicht, was ohne Klick, nach dem Ablehnen und nach dem Zustimmen geschieht, und meldet, wo sich das nicht deckt, zum Beispiel wenn sich nach dem Ablehnen an einigen Verbindungen nichts ändert.`,
            ],
            question: msg`Meine Seite hat einen Banner. Warum meldet der Bericht trotzdem etwas?`,
        },
        {
            answer: [
                msg`Die Prüfung muss den Banner erkennen und bedienen können, um Ablehnen und Zustimmen durchzuspielen. Gelingt das nicht, zum Beispiel weil die Prüfung den Banner nicht erkannt hat, steht die Regel als „nicht geprüft“ mit Grund im Bericht. Das ist keine Entwarnung.`,
            ],
            question: msg`Was bedeutet „nicht geprüft“ beim Banner?`,
        },
        {
            answer: [
                msg`Die Prüfung liest die Beschriftungen der Schaltflächen per Textsuche. Findet sie auf der ersten Ebene kein Ablehnen, meldet der Bericht, dass sie keines gefunden hat, nicht, dass es fehlt. Sieh dann selbst nach, wie dein Banner aussieht, denn eine ungewöhnliche Beschriftung kann der Textsuche entgehen.`,
            ],
            question: msg`Erkennt die Prüfung ein Ablehnen auch bei ungewöhnlicher Beschriftung?`,
        },
        {
            answer: [
                msg`Eine Regel sucht nach einer dauerhaften Möglichkeit, die Wahl zu widerrufen. Findet sie keine, meldet der Bericht das als Beobachtung und nennt als Grundlage DSGVO Art. 7 Abs. 3.`,
            ],
            question: msg`Prüft Lanthari, ob ich meine Wahl im Banner später widerrufen kann?`,
        },
    ],
    facts: () => [],
    formLabel: msg`Cookie-Banner prüfen`,
    groups: CARD_GROUPS.consent,
    headDescription: msg`Was tut deine Website, bevor und nachdem jemand im Cookie-Banner wählt? Prüfe kostenlos und ohne Konto: Anfragen, gespeicherte Einträge, Ablehnen und Widerruf.`,
    headTitle: msg`Cookie-Banner testen und prüfen, kostenlos`,
    id: "cookie-banner",
    intro: msg`Lanthari öffnet deine Website ohne Klick, nach dem Ablehnen und nach dem Zustimmen und beobachtet, was in jedem Zustand geladen und gespeichert wird.`,
    linkTitle: msg`Cookie-Banner prüfen`,
    looksAt: [
        msg`Ein Browser öffnet die Seite in vier Zuständen: ohne Klick im Banner, nach dem Ablehnen, nach dem Zustimmen und mit dem Signal Global Privacy Control. In jedem Zustand hält die Prüfung fest, welche Anfragen hinausgehen und was auf dem Gerät gespeichert wird.`,
        msg`Vor jedem Klick: Welche Einträge liegen schon auf dem Gerät, welche fremden Server werden kontaktiert, und ist ein Schalter im Banner schon gesetzt?`,
        msg`Am Banner selbst: ob auf der ersten Ebene ein Ablehnen steht, wie die Schaltflächen beschriftet sind, ob der Banner Links zu Impressum oder Datenschutz verdeckt und ob es danach einen dauerhaften Weg gibt, die Wahl zu widerrufen.`,
        msg`Nach der Wahl: ob die Wahl an Verbindungen und Einträgen etwas ändert, ob der Banner nach dem Ablehnen erneut erscheint und wie lange das Cookie des Banners bestehen bleibt.`,
    ],
    navText: msg`Was die Seite lädt und speichert, bevor jemand im Banner wählt, und was danach passiert.`,
    navTitle: msg`Cookie-Banner`,
    notDone: [
        msg`Sie sagt nicht, ob ein Eintrag oder eine Anfrage eine Einwilligung braucht. Der Bericht beschreibt, was beobachtet wurde. Die Einordnung ist Sache einer Fachperson.`,
        msg`Sie ändert nichts an deinem Banner und richtet keinen ein. Sie beobachtet von außen, was ein Cookie-Banner auf einer Website tut.`,
        msg`Sie öffnet die Startseite. Was auf anderen Seiten oder erst nach weiteren Aktionen geladen wird, sieht sie nicht.`,
    ],
    posts: ["regelwerk-version-22-cookie-banner-die-spaet-erscheinen", "was-ein-website-check-von-aussen-sieht"],
    related: ["legal-pages", "technical"],
    reportShows: [
        msg`Bei gespeicherten Einträgen nennt der Bericht Name und Domain und ob der Eintrag von der Website selbst oder von einem Dritten stammt, bei Anfragen den Server.`,
        msg`Der Bericht sagt, in welchem Zustand etwas beobachtet wurde: vor dem Klick, nach dem Ablehnen oder nach dem Zustimmen.`,
        msg`Konnte ein Zustand nicht hergestellt werden, etwa weil der Banner nicht erkannt oder nicht zu bedienen war, steht das als „nicht geprüft“ mit Grund im Bericht, nicht als „in Ordnung“.`,
    ],
    rules: [
        { basis: ["TDDDG § 25 Abs. 1"], basisEn: ["TDDDG § 25 para. 1 (Telecommunications Digital Services Data Protection Act)"], de: "Vor jedem Klick wird etwas auf dem Gerät gespeichert", en: "Something is stored on the device before any click", id: "consent-storage-before-click" },
        { basis: ["DSGVO Art. 6 Abs. 1"], basisEn: ["DSGVO Art. 6 para. 1 (General Data Protection Regulation)"], de: "Vor jedem Klick wird ein fremder Server kontaktiert", en: "A third-party server is contacted before any click", id: "consent-third-party-before-click" },
        {
            basis: ["DSK, Orientierungshilfe Digitale Dienste, Version 1.2 (Stand November 2024), Rz. 124, 48, 58-60"],
            basisEn: ["DSK, Orientierungshilfe Digitale Dienste, version 1.2 (as of November 2024), margin no. 124, 48, 58-60 (German Data Protection Conference; guidance on digital services)"],
            de: "Auf der ersten Ebene des Banners wurde kein Ablehnen gefunden",
            en: "No reject option was found on the first layer of the banner",
            id: "consent-reject-first-layer",
        },
        { basis: ["DSGVO Art. 4 Nr. 11"], basisEn: ["DSGVO Art. 4 no. 11 (General Data Protection Regulation)"], de: "Ein Schalter ist vor jeder Eingabe gesetzt", en: "A switch is set before any input", id: "consent-pre-ticked-toggle" },
        {
            basis: ["DSGVO Art. 7 Abs. 3"],
            basisEn: ["DSGVO Art. 7 para. 3 (General Data Protection Regulation)"],
            de: "Eine dauerhafte Möglichkeit zum Widerruf wurde nicht gefunden",
            en: "A permanent way to withdraw consent was not found",
            id: "consent-withdrawal-control",
        },
    ],
    title: msg`Cookie-Banner prüfen.`,
};
