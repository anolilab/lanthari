import { msg } from "@lingui/core/macro";

import { CARD_GROUPS } from "~/lib/rule-counts";

import type { Topic } from "../types";

export const legalPages: Topic = {
    dim: msg`Gefunden und abgeglichen.`,
    faq: () => [
        {
            answer: [
                msg`Die Prüfung sucht im Text nach Wörtern und Mustern, die zu einer Angabe gehören, bei der Anschrift zum Beispiel nach Straße mit Hausnummer, Postleitzahl und Ort. Findet sie nichts, kann die Angabe fehlen, oder sie steht in anderen Worten da. Darum sagen diese Befunde, was die Textsuche nicht gefunden hat, und nicht, dass etwas fehlt.`,
            ],
            question: msg`Was heißt es, wenn die Textsuche etwas nicht gefunden hat?`,
        },
        {
            answer: [
                msg`An der Beschriftung eines Links oder an einem Wort in seiner Adresse, zum Beispiel „Impressum“ oder „Datenschutz“. Links in der Fußzeile zählen zuerst, danach die Navigation. Heißt dein Link anders, kann die Prüfung ihn verfehlen. Dann steht im Bericht, dass kein Link gefunden wurde.`,
            ],
            question: msg`Wie erkennt die Prüfung mein Impressum und meine Datenschutzerklärung?`,
        },
        {
            answer: [
                msg`Der Browser meldet die Server, an die die Startseite beim Laden Anfragen schickt, zum Beispiel für Schriften. Der Bericht gleicht sie mit dem Text der Datenschutzerklärung ab. Dabei kann ein Name der Textsuche entgehen, weil die Erklärung den Dienst anders nennt.`,
            ],
            question: msg`Warum nennt der Bericht Dienste, die ich nicht kenne?`,
        },
        {
            answer: [
                msg`Nein. Lanthari liest, welche Angaben die Textsuche findet, und stellt sie den Diensten gegenüber, die die Seite lädt. Ob der Text für dein Unternehmen richtig und vollständig ist, klärst du am besten mit einer Rechtsberatung.`,
            ],
            question: msg`Prüft Lanthari, ob meine Datenschutzerklärung rechtlich richtig ist?`,
        },
        {
            answer: [
                msg`Diese Angaben brauchen nur manche Anbieter. Ob das auf dich zutrifft, weiß die Prüfung nicht. Darum steht dort meist eine offene Frage an dich. Nennt dein Impressum eine eingetragene Rechtsform ohne Registernummer, meldet der Bericht das als Beobachtung.`,
            ],
            question: msg`Warum fragt der Bericht nach Schlichtung, Datenschutzbeauftragten oder Registern?`,
        },
    ],
    facts: () => [],
    formLabel: msg`Rechtstexte prüfen`,
    groups: CARD_GROUPS.doc,
    headDescription: msg`Sind Impressum und Datenschutzerklärung erreichbar, welche Angaben findet die Textsuche, stehen geladene Dienste drin? Kostenlos und ohne Konto prüfen.`,
    headTitle: msg`Impressum und Datenschutzerklärung prüfen, kostenlos`,
    id: "legal-pages",
    intro: msg`Lanthari sucht beide Seiten auf deiner Website, liest sie und vergleicht die Datenschutzerklärung mit den Diensten, die die Seite wirklich lädt.`,
    linkTitle: msg`Impressum und Datenschutzerklärung prüfen`,
    looksAt: [
        msg`Ob es einen Link zum Impressum und einen zur Datenschutzerklärung gibt, ob beide zu einer frei erreichbaren Seite führen und ob sie von den gelesenen Seiten aus in zwei Klicks erreichbar sind. Zwei Klicks sind ein Richtwert der Prüfung, DDG § 5 nennt keine Zahl.`,
        msg`Im Impressum sucht die Prüfung per Textsuche nach Anschrift, Vertretungsberechtigtem, E-Mail-Adresse, einem zweiten Kontaktweg und einer Registernummer. Bei Angaben, die nur für bestimmte Anbieter gelten, stellt der Bericht meist eine Frage und meldet nur, was die Seiten zeigen.`,
        msg`In der Datenschutzerklärung sucht sie per Textsuche nach Angaben wie Verantwortlichem, Rechtsgrundlage, Empfängern, Drittländern, Speicherdauer, Betroffenenrechten, Widerruf und Beschwerderecht. Die Regeln stützen sich auf Art. 13 DSGVO.`,
        msg`Dann gleicht sie die Dienste, die der Browser beim Laden der Startseite angesprochen hat, mit den Namen in der Datenschutzerklärung ab. Nennt die Erklärung Dienste, die nicht geladen wurden, steht auch das im Bericht.`,
        msg`Einzelne Regeln betreffen Hinweise, die nur manche Seiten brauchen: Verbraucherschlichtung, Links mit Partnerkennung, Gewinnspiele und den Hinweis auf eine KI im Chat.`,
    ],
    navText: msg`Ob beide Seiten erreichbar sind, ihre Angaben per Textsuche zu finden sind und zu den geladenen Diensten passen.`,
    navTitle: msg`Impressum & Datenschutz`,
    notDone: [
        msg`Sie prüft nicht, ob ein Text richtig oder vollständig ist. Eine Angabe, die die Textsuche findet, muss nicht stimmen, und eine, die sie nicht findet, kann in anderen Worten dastehen.`,
        msg`Sie kennt dein Unternehmen nicht. Ob Angaben wie Datenschutzbeauftragter, Register oder Schlichtung für dich nötig sind, weiß der Bericht nicht und stellt dazu meist eine Frage.`,
        msg`Sie erfasst nur die Dienste, die die Startseite beim Laden anspricht. Ein Dienst, der erst nach einem Klick oder auf einer anderen Seite geladen wird, fehlt in dem Abgleich.`,
    ],
    posts: ["os-plattform-link-entfernen", "was-ein-website-check-von-aussen-sieht", "so-liest-lanthari-deine-website"],
    related: ["cookie-banner", "shop"],
    reportShows: [
        msg`Bei Regeln, die per Textsuche arbeiten, sagt der Bericht, was die Suche gesehen hat, nicht, was in deinem Text steht.`,
        msg`Beim Abgleich nennt der Bericht die geladenen Dienste und die Seite der Datenschutzerklärung, die er gelesen hat.`,
        msg`Bei Angaben, die nur für bestimmte Anbieter gelten, kommt meist eine offene Frage an dich. Meldet der Bericht dazu etwas, beschreibt er, was die gelesenen Seiten zeigen.`,
    ],
    rules: [
        { basis: ["DDG § 5 Abs. 1"], basisEn: ["DDG § 5 para. 1 (German Digital Services Act)"], de: "Kein Link zum Impressum gefunden", en: "No link to an imprint found", id: "legal-imprint-link-not-found" },
        {
            basis: ["DDG § 5 Abs. 1 Nr. 1"],
            basisEn: ["DDG § 5 para. 1 no. 1 (German Digital Services Act)"],
            de: "Im Impressum wurde keine Anschrift per Textsuche gefunden",
            en: "No postal address found in the imprint by text search",
            id: "legal-imprint-address-missing",
        },
        {
            basis: ["DSGVO Art. 13 Abs. 1 Buchstabe e"],
            basisEn: ["DSGVO Art. 13 para. 1 point e (General Data Protection Regulation)"],
            de: "In der Datenschutzerklärung wurden keine Empfänger per Textsuche gefunden",
            en: "No recipients found in the privacy policy by text search",
            id: "legal-privacy-recipients-missing",
        },
        {
            basis: ["DSGVO Art. 13 Abs. 1 Buchstabe e"],
            basisEn: ["DSGVO Art. 13 para. 1 point e (General Data Protection Regulation)"],
            de: "Geladene Dienste stehen nicht in der Datenschutzerklärung",
            en: "Loaded services are not in the privacy policy",
            id: "legal-privacy-service-not-named",
        },
        { basis: ["DDG § 5 Abs. 1"], basisEn: ["DDG § 5 para. 1 (German Digital Services Act)"], de: "Das Impressum nennt noch das Telemediengesetz", en: "The imprint still names the Telemediengesetz", id: "legal-imprint-tmg-reference" },
        {
            basis: ["DDG § 5 Abs. 1 Nr. 6"],
            basisEn: ["DDG § 5 para. 1 no. 6 (German Digital Services Act)"],
            de: "Im Impressum steht ein Platzhalter statt der Umsatzsteuer-Identifikationsnummer",
            en: "The imprint has a placeholder instead of the VAT identification number",
            id: "legal-imprint-vat-id-placeholder",
        },
        {
            basis: [
                "DSGVO Art. 45 Abs. 1",
                "Durchführungsbeschluss (EU) 2016/1250 (EU-US Privacy Shield, für ungültig erklärt)",
                "EuGH C-311/18 (Schrems II), Urteil vom 16. Juli 2020",
                "Durchführungsbeschluss (EU) 2023/1795 (EU-US Data Privacy Framework)",
            ],
            basisEn: [
                "DSGVO Art. 45 para. 1 (General Data Protection Regulation)",
                "Implementing Decision (EU) 2016/1250 (EU-US Privacy Shield, annulled)",
                "CJEU C-311/18 (Schrems II), judgment of 16 July 2020",
                "Implementing Decision (EU) 2023/1795 (EU-US Data Privacy Framework)",
            ],
            de: "Die Datenschutzerklärung nennt noch das EU-US Privacy Shield",
            en: "The privacy policy still names the EU-US Privacy Shield",
            id: "legal-privacy-privacy-shield-reference",
        },
        {
            basis: [
                "Staatsvertrag zur Modernisierung der Medienordnung in Deutschland Art. 2 (RStV aufgehoben, in Kraft seit 7. November 2020)",
                "MStV § 18 Abs. 2 (Fassung des 5. MAEStV)",
            ],
            basisEn: [
                "Interstate treaty on the modernisation of the media order in Germany Art. 2 (RStV repealed, in force since 7 November 2020)",
                "MStV (Media State Treaty) § 18 para. 2 (as amended by the 5. MAEStV)",
            ],
            de: "Das Impressum nennt noch den Rundfunkstaatsvertrag",
            en: "The imprint still names the Rundfunkstaatsvertrag",
            id: "legal-imprint-rstv-reference",
        },
        {
            basis: [
                "DDG § 5 Abs. 1 Nr. 6",
                "Bundeszentralamt für Steuern, Aufbau der Umsatzsteuer-Identifikationsnummer in den EU-Mitgliedstaaten",
            ],
            basisEn: [
                "DDG § 5 para. 1 no. 6 (German Digital Services Act)",
                "Federal Central Tax Office, structure of the VAT identification number in the EU member states (in German)",
            ],
            de: "Die Umsatzsteuer-Identifikationsnummer im Impressum hat nicht die deutsche Form",
            en: "The VAT identification number in the imprint does not have the German form",
            id: "legal-imprint-vat-id-malformed",
        },
        {
            basis: ["DDG § 5 Abs. 1"],
            basisEn: ["DDG § 5 para. 1 (German Digital Services Act)"],
            de: "Das Impressum enthält Platzhalter aus einer Vorlage",
            en: "The imprint contains placeholders from a template",
            id: "legal-imprint-template-text",
        },
        {
            basis: ["DSGVO Art. 13 Abs. 1"],
            basisEn: ["DSGVO Art. 13 para. 1 (General Data Protection Regulation)"],
            de: "Die Datenschutzerklärung enthält Platzhalter aus einer Vorlage",
            en: "The privacy policy contains placeholders from a template",
            id: "legal-privacy-template-text",
        },
    ],
    title: msg`Impressum und Datenschutzerklärung prüfen.`,
};
