import { msg } from "@lingui/core/macro";

import { CARD_GROUPS } from "~/lib/rule-counts";

import { planById } from "../../../../lunora/plans";
import type { Topic } from "../types";

/** Pages besides the start page, the navigation and the legal pages that the free check reads. */
const pages = planById("free").limits.pagesPerCheck;

export const shop: Topic = {
    dim: msg`Widerruf und Preisangaben.`,
    faq: () => [
        {
            answer: [
                msg`Ja, die übrigen Gruppen laufen unabhängig davon. Die Shop-Regeln laufen nur, wenn die gelesenen Seiten nach einem Shop aussehen. Hat die Prüfung keinen Shop erkannt, führt der Bericht die Shop-Regeln als nicht zutreffend auf und meldet nichts aus dieser Gruppe.`,
            ],
            question: msg`Läuft die Prüfung auch bei einer Website, die kein Shop ist?`,
        },
        {
            answer: [
                msg`Eine Regel sucht auf den gelesenen Seiten nach einem Link oder einer Schaltfläche, über die sich ein Widerruf erklären lässt. Die Regel stützt sich auf BGB § 356a Abs. 1. Was das Gesetz dafür verlangt, steht im Gesetzestext. Die Prüfung stellt nur fest, ob sie so etwas auf den gelesenen Seiten findet.`,
            ],
            question: msg`Was ist mit der Widerrufsfunktion gemeint?`,
        },
        {
            answer: [
                msg`Die Prüfung liest nur einen Teil der Seiten und sucht per Textsuche. Steht die Angabe auf einer Seite, die sie nicht gelesen hat, oder in anderen Worten, findet sie sie nicht. Ein Ergebnis gilt darum nur für die gelesenen Seiten.`,
            ],
            question: msg`Warum meldet der Bericht „nicht gefunden“, obwohl die Angabe in meinem Shop steht?`,
        },
        {
            answer: [
                msg`Ob Kunden die Kosten der Rücksendung tragen, ob du Abos anbietest und ob du Geschäftsbedingungen verwendest, weiß nur du. Wo die gelesenen Seiten dazu nichts zeigen oder auf ein Abo hindeuten, stellt der Bericht deshalb eine offene Frage. Als Grundlage nennt er unter anderem BGB § 357 Abs. 5, BGB § 312k Abs. 1 und BGB § 312i.`,
            ],
            question: msg`Warum fragt der Bericht nach Rücksendekosten, Abos oder Geschäftsbedingungen?`,
        },
        {
            answer: [
                msg`Die kostenlose Prüfung liest die Startseite, die Navigation, die rechtlichen Seiten und bis zu ${pages} weitere Seiten der Website. Für die Shop-Regeln kommen, wenn nötig, Seiten zu Widerruf, Versand und Geschäftsbedingungen sowie einige Produktseiten dazu.`,
            ],
            question: msg`Wie viele Seiten liest die Prüfung in einem Shop?`,
        },
    ],
    facts: () => [],
    formLabel: msg`Shop prüfen`,
    groups: CARD_GROUPS.shop,
    headDescription: msg`Prüfe kostenlos und ohne Konto, ob dein Shop Widerrufsinformationen, Preisangaben und Versandhinweise zeigt. Der Bericht nennt die Grundlage je Regel.`,
    headTitle: msg`Shop-Pflichten prüfen`,
    id: "shop",
    intro: msg`Sieht die Website nach einem Shop aus, liest Lanthari Widerrufsinformationen, Preisangaben sowie Hinweise zu Versand und Lieferzeit und meldet, was sich dort findet und was nicht.`,
    linkTitle: msg`Shop-Pflichten prüfen`,
    looksAt: [
        msg`Die Shop-Regeln laufen, wenn die gelesenen Seiten nach einem Shop aussehen, etwa wegen eines Warenkorbs, einer Schaltfläche zum Einkaufen, eines Shopsystems oder von Produktdaten. Sieht die Seite nicht danach aus, laufen sie nicht.`,
        msg`Widerruf: ob eine Widerrufsbelehrung mit Frist und Muster-Widerrufsformular zu finden ist und ob es eine Widerrufsfunktion gibt. Weicht deren Beschriftung ab, stellt der Bericht eine Frage dazu.`,
        msg`Preise: ob Produktseiten einen Preis im Text zeigen, ob ein Hinweis auf Umsatzsteuer und Versandkosten zu finden ist, ob Preise als Nettopreise erscheinen, ob bei einer Preissenkung der niedrigste Preis der letzten 30 Tage steht und ob eine Lieferzeit genannt wird.`,
        msg`Abos und Geschäftsbedingungen: Wo die Seite Abos oder Mitgliedschaften erwähnt, stellt der Bericht eine Frage dazu, und ebenso, wenn die gelesenen Seiten keine Allgemeinen Geschäftsbedingungen zeigen.`,
        msg`Besondere Waren: Bei Elektrogeräten geht es um die WEEE-Registrierungsnummer, bei Verpackungen um die Registrierung im Verpackungsregister, bei Tabakwaren um die Altersprüfung.`,
    ],
    navText: msg`Widerrufsinformation und Widerrufsfunktion, Preis- und Versandangaben, Lieferzeit und Hinweise zu besonderen Waren.`,
    navTitle: msg`Shop-Pflichten`,
    notDone: [
        msg`Sie bestellt nichts und löst im Shop nichts aus. Sie liest Seiten, darunter Widerrufs-, Versand- und einige Produktseiten, öffnet aber den Bestellvorgang nicht. Regeln, die ihn bräuchten, etwa zur Beschriftung der Bestellschaltfläche, stehen im Bericht als „nicht geprüft“.`,
        msg`Sie kennt dein Sortiment und deine Verträge nicht. Ob eine Pflicht für dich gilt, etwa bei Abos oder besonderen Waren, weiß der Bericht nicht und stellt dazu oft eine Frage.`,
    ],
    posts: ["os-plattform-link-entfernen", "so-liest-lanthari-deine-website", "was-ein-website-check-von-aussen-sieht"],
    related: ["legal-pages", "cookie-banner"],
    reportShows: [
        msg`Befunde sagen, was auf den gelesenen Seiten nicht gefunden wurde, nicht, dass etwas fehlt: Eine Seite, die die Prüfung nicht gelesen hat, kann die Angabe enthalten.`,
        msg`Wo nur du die Antwort kennst, etwa zu Abos, Rücksendekosten oder Geschäftsbedingungen, stellt der Bericht eine offene Frage.`,
        msg`Zu jeder Regel nennt der Bericht die Vorschrift, auf die sie sich stützt, in dieser Gruppe vor allem aus BGB, EGBGB und PAngV.`,
    ],
    rules: [
        {
            basis: ["EGBGB Art. 246a § 1 Abs. 2 Satz 1 Nr. 1", "BGB § 356 Abs. 3"],
            basisEn: ["EGBGB Art. 246a § 1 para. 2 sentence 1 no. 1 (Introductory Act to the Civil Code)", "BGB § 356 para. 3 (German Civil Code)"],
            de: "Keine Widerrufsbelehrung auf den gelesenen Seiten gefunden",
            en: "No withdrawal information found on the pages read",
            id: "shop-withdrawal-page-missing",
        },
        {
            basis: ["BGB § 356a Abs. 1"],
            basisEn: ["BGB § 356a para. 1 (German Civil Code)"],
            de: "Keine Widerrufsfunktion auf den gelesenen Seiten gefunden",
            en: "No withdrawal function found on the pages read",
            id: "shop-withdrawal-function-missing",
        },
        {
            basis: ["PAngV § 6 Abs. 1 Nr. 2 und Abs. 2"],
            basisEn: ["PAngV § 6 para. 1 no. 2 and para. 2 (Price Indication Ordinance)"],
            de: "Kein Hinweis auf Versandkosten gefunden",
            en: "No notice about shipping costs found",
            id: "shop-shipping-notice-missing",
        },
        {
            basis: ["PAngV § 11 Abs. 1 und 4"],
            basisEn: ["PAngV § 11 para. 1 and 4 (Price Indication Ordinance)"],
            de: "Preissenkung ohne Angabe des niedrigsten Preises der letzten 30 Tage gefunden",
            en: "Price reduction found without the lowest price of the last 30 days",
            id: "shop-lowest-price-missing",
        },
        {
            basis: ["PAngV § 6 Abs. 1 Nr. 1"],
            basisEn: ["PAngV § 6 para. 1 no. 1 (Price Indication Ordinance)"],
            de: "Kein Hinweis auf die enthaltene Umsatzsteuer gefunden",
            en: "No notice about VAT included in prices found",
            id: "shop-vat-notice-missing",
        },
    ],
    title: msg`Shop-Pflichten prüfen.`,
};
