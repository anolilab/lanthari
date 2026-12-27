import type { StepDefinition } from "@/lib/site-check/types";

/**
 * The priority-list entries the shop rules point to with `stepKey` (plan 006), listed in `steps.ts`. German texts are
 * neutral, with no `du` and no `Sie`.
 */

const shopSteps: ReadonlyArray<StepDefinition> = [
    {
        key: "shop-withdrawal-information",
        text: {
            de: "Die Widerrufsbelehrung mit der Frist von 14 Tagen und dem Muster-Widerrufsformular bereitstellen, vom Footer und vom Bestellvorgang aus erreichbar, und angeben, wer die Kosten der Rücksendung trägt.",
            en: "Provide the withdrawal information with the 14-day period and the model withdrawal form, reachable from the footer and the order process, and state who bears the cost of returns.",
        },
        title: { de: "Widerrufsbelehrung vervollständigen", en: "Complete the withdrawal information" },
    },
    {
        key: "shop-withdrawal-function",
        text: {
            de: "Eine Widerrufsfunktion mit der Beschriftung „Vertrag widerrufen“ gut sichtbar bereitstellen und im zweiten Schritt „Widerruf bestätigen“ anbieten.",
            en: "Provide a clearly visible withdrawal function labelled “Vertrag widerrufen” and offer “Widerruf bestätigen” in the second step.",
        },
        title: { de: "Widerrufsfunktion bereitstellen", en: "Provide the withdrawal function" },
    },
    {
        key: "shop-cancellation-button",
        text: {
            de: "Bei Abos und Mitgliedschaften eine ständig erreichbare Schaltfläche „Verträge hier kündigen“ bereitstellen, die zu einer Bestätigungsseite mit „jetzt kündigen“ führt.",
            en: "For subscriptions and memberships, provide a permanently reachable button “Verträge hier kündigen” that leads to a confirmation page with “jetzt kündigen”.",
        },
        title: { de: "Kündigungsschaltfläche bereitstellen", en: "Provide the cancellation button" },
    },
    {
        key: "shop-price-information",
        text: {
            de: "Bei den Preisen angeben, dass sie die Umsatzsteuer enthalten und ob Versandkosten anfallen, Grundpreise und den niedrigsten Preis der letzten 30 Tage nennen, wo sie verlangt sind, und an jedem Produkt einen Preis zeigen.",
            en: "State next to the prices that they include VAT and whether shipping costs are added, give unit prices and the lowest price of the last 30 days where they are required, and show a price at every product.",
        },
        title: { de: "Preisangaben prüfen", en: "Check the price information" },
    },
    {
        key: "shop-order-information",
        text: {
            de: "Die Lieferzeit nennen und klären, ob Allgemeine Geschäftsbedingungen gelten und bei Vertragsschluss abrufbar sind.",
            en: "State the delivery time and clarify whether general terms apply and are retrievable at conclusion.",
        },
        title: { de: "Angaben zur Bestellung ergänzen", en: "Add the information about ordering" },
    },
    {
        key: "shop-order-process",
        text: {
            de: "Die letzte Schaltfläche im Bestellvorgang mit „zahlungspflichtig bestellen“ beschriften und zu Beginn des Bestellvorgangs Zahlungsmittel und Lieferbeschränkungen nennen.",
            en: "Label the last button of the order process “zahlungspflichtig bestellen” and name payment methods and delivery restrictions at the start of the order process.",
        },
        title: { de: "Bestellvorgang prüfen", en: "Check the order process" },
    },
    {
        key: "shop-goods-duties",
        text: {
            de: "Klären, ob der Shop als Hersteller von Elektrogeräten und von Verpackungen registriert sein und die Registrierungsnummer nennen muss, und wie sichergestellt wird, dass Tabakwaren und nikotinhaltige Erzeugnisse nur Volljährige erhalten.",
            en: "Find out whether the shop has to be registered as a manufacturer of electrical devices and of packaging and has to state the registration number, and how it is ensured that tobacco and nicotine products reach only adults.",
        },
        title: { de: "Pflichten bei Geräten, Verpackungen und Altersgrenzen klären", en: "Clarify the duties for devices, packaging and age limits" },
    },
    {
        key: "shop-product-safety",
        text: {
            de: "Klären, ob bei jedem Produkt im Angebot der Hersteller mit Name sowie Post- und E-Mail-Adresse, bei einem Hersteller außerhalb der EU die verantwortliche Person in der EU, die Angaben zur Identifizierung des Produkts und etwaige Warn- und Sicherheitshinweise stehen.",
            en: "Find out whether every product offer shows the manufacturer with name and postal and e-mail address, for a manufacturer outside the EU the responsible person in the EU, the details that identify the product and any warnings and safety information.",
        },
        title: { de: "Produktsicherheitsangaben im Angebot klären", en: "Clarify the product safety details in the offer" },
    },
    {
        key: "shop-energy-label",
        text: {
            de: "Klären, ob bei jedem Produkt mit Energielabel im Angebot das Label in der Nähe des Preises steht und das Produktdatenblatt abrufbar ist.",
            en: "Find out whether every product with an energy label on offer shows the label near the price and has a retrievable product information sheet.",
        },
        title: { de: "Energielabel im Angebot klären", en: "Clarify the energy label in the offer" },
    },
    {
        key: "shop-textile-labelling",
        text: {
            de: "Klären, ob bei jedem Textilerzeugnis im Angebot die Faserzusammensetzung mit Fasernamen und Prozentanteilen vor dem Kauf deutlich sichtbar angegeben ist.",
            en: "Find out whether every textile product on offer states the fibre composition with fibre names and percentage shares, clearly visible before the purchase.",
        },
        title: { de: "Faserzusammensetzung im Angebot klären", en: "Clarify the fibre composition in the offer" },
    },
    {
        key: "shop-battery-information",
        text: {
            de: "Klären, ob der Shop Batterien als eigene Produkte an Endnutzer abgibt, und wenn ja, die Informationen zu Rückgabe und Sammlung leicht auffindbar auf der Internetseite geben oder der Warensendung beilegen.",
            en: "Find out whether the shop supplies batteries as products of their own to end users and, if it does, give the information on returning and collecting waste batteries easy to find on the website or enclose it with the parcel.",
        },
        title: { de: "Informationen über Altbatterien klären", en: "Clarify the information on waste batteries" },
    },
    {
        key: "shop-identity-ch",
        text: {
            de: "Name oder Firma, Anschrift und E-Mail-Adresse des Anbieters klar und vollständig als sichtbaren Text angeben, zum Beispiel im Impressum, das von jeder Seite aus verlinkt ist.",
            en: "State the provider's name or firm, address and e-mail address clearly and completely as visible text, for example in an imprint that every page links to.",
        },
        title: { de: "Identität und Kontaktadresse des Anbieters angeben", en: "State the provider's identity and contact address" },
    },
];

export default shopSteps;
