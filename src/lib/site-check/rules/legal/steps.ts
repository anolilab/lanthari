import type { StepDefinition } from "@/lib/site-check/types";

/**
 * The priority-list entries the legal rules point to with `stepKey`. The report merges them into its own list in
 * `steps.ts`. Each text names what to do, never what the law requires.
 */
const legalSteps: ReadonlyArray<StepDefinition> = [
    {
        key: "legal-reach",
        text: {
            de: "Impressum und Datenschutzerklärung in Kopf- oder Fußzeile aller Seiten verlinken und prüfen, dass beide Seiten ohne Anmeldung mit Status 200 antworten.",
            en: "Link the imprint and the privacy policy in the header or footer of every page and check that both pages answer with status 200 without a sign-in.",
        },
        title: { de: "Impressum und Datenschutzerklärung erreichbar machen", en: "Make the imprint and the privacy policy reachable" },
    },
    {
        key: "legal-imprint",
        text: {
            de: "Das Impressum mit den Angaben nach DDG § 5 abgleichen und Fehlendes ergänzen, zum Beispiel Anschrift, E-Mail, einen zweiten Kontaktweg, Vertretungsberechtigten und Registernummer. Das Telemediengesetz nicht mehr nennen.",
            en: "Compare the imprint with the details in DDG § 5 and add what is missing, for example address, e-mail, a second means of contact, authorised representative and register number. Stop naming the Telemediengesetz.",
        },
        title: { de: "Impressum vervollständigen", en: "Complete the imprint" },
    },
    {
        key: "legal-imprint-at",
        text: {
            de: "Das Impressum mit den Angaben nach ECG § 5 Abs. 1 abgleichen und Fehlendes ergänzen, zum Beispiel Anschrift und E-Mail, und klären, ob weitere Angaben nach ECG § 5 oder die Offenlegung nach MedienG § 25 nötig sind.",
            en: "Compare the imprint with the details in ECG § 5(1) and add what is missing, for example address and e-mail, and find out whether further details under ECG § 5 or the disclosure under MedienG § 25 are needed.",
        },
        title: { de: "Impressum nach österreichischem Recht vervollständigen", en: "Complete the imprint under Austrian law" },
    },
    {
        key: "legal-disputes",
        text: {
            de: "Klären, ob an Verbraucher verkauft wird und ob ein Hinweis zur Verbraucherschlichtung nötig ist, und den Link zur eingestellten EU-Plattform entfernen.",
            en: "Find out whether the site sells to consumers and whether a consumer arbitration notice is needed, and remove the link to the closed EU platform.",
        },
        title: { de: "Hinweis zur Verbraucherschlichtung klären", en: "Clarify the consumer arbitration notice" },
    },
    {
        key: "legal-advertising",
        text: {
            de: "Werbung und Partnerlinks sichtbar als Werbung kennzeichnen und bei Gewinnspielen die Teilnahmebedingungen verlinken.",
            en: "Label advertising and partner links visibly as advertising and link the conditions of participation for prize draws.",
        },
        title: { de: "Werbung kennzeichnen", en: "Label advertising" },
    },
    {
        key: "legal-privacy",
        text: {
            de: "Die Datenschutzerklärung mit den Angaben aus Art. 13 DSGVO durchgehen und die offenen Fragen klären. Die Textsuche ersetzt keine Prüfung durch eine Fachperson.",
            en: "Go through the privacy policy against the details in Art. 13 GDPR and settle the open questions. The text search does not replace a review by a specialist.",
        },
        title: { de: "Datenschutzerklärung durchgehen", en: "Go through the privacy policy" },
    },
    {
        key: "legal-privacy-ch",
        text: {
            de: "Die Datenschutzerklärung mit den Angaben nach Art. 19 DSG abgleichen und die offenen Fragen klären, zum Beispiel Verantwortlicher, Zweck, Empfänger und Bekanntgabe ins Ausland. Die Textsuche ersetzt keine Prüfung durch eine Fachperson.",
            en: "Compare the privacy policy with the details in Art. 19 DSG and settle the open questions, for example controller, purpose, recipients and disclosure abroad. The text search does not replace a review by a specialist.",
        },
        title: { de: "Datenschutzerklärung nach Schweizer Recht durchgehen", en: "Go through the privacy policy under Swiss law" },
    },
    {
        key: "legal-privacy-services",
        text: {
            de: "Die Dienste, die die Seite lädt, mit der Datenschutzerklärung und dem Banner abgleichen, und Dienste, die nicht mehr gebraucht werden, entfernen.",
            en: "Compare the services the site loads with the privacy policy and the banner, and remove services that are no longer needed.",
        },
        title: { de: "Datenschutzerklärung mit den geladenen Diensten abgleichen", en: "Compare the privacy policy with the loaded services" },
    },
    {
        key: "legal-ai-chat",
        text: {
            de: "Klären, ob ein Chat auf der Seite eine künstliche Intelligenz einsetzt, und wenn ja, vor oder mit der ersten Nachricht sagen, dass man mit einem KI-System schreibt.",
            en: "Find out whether a chat on the site uses artificial intelligence, and if it does, say before or with the first message that the person is writing with an AI system.",
        },
        title: { de: "Hinweis auf eine KI im Chat klären", en: "Clarify the note that a chat is an AI" },
    },
    {
        key: "legal-forms",
        text: {
            de: "Bei Formularen, die Angaben abfragen, prüfen, ob ein Hinweis mit Link zur Datenschutzerklärung dabeisteht, und bei einer Newsletter-Anmeldung klären, wie die Anmeldung bestätigt wird.",
            en: "For forms that ask for details, check whether a note with a link to the privacy policy stands with them, and for a newsletter sign-up find out how the sign-up is confirmed.",
        },
        title: { de: "Hinweise bei Formularen klären", en: "Clarify the notes at forms" },
    },
    {
        key: "legal-reviews",
        text: {
            de: "Klären, ob und wie sichergestellt wird, dass die gezeigten Bewertungen von Kundinnen und Kunden stammen, die das Produkt oder die Leistung tatsächlich genutzt oder gekauft haben, und das in der Nähe der Bewertungen oder auf einer verlinkten Seite sagen.",
            en: "Find out whether and how it is ensured that the reviews shown come from customers who actually used or bought the product or service, and say so near the reviews or on a linked page.",
        },
        title: { de: "Prüfung der Bewertungen klären", en: "Clarify how reviews are checked" },
    },
    {
        key: "legal-claims",
        text: {
            de: "Klären, womit sich die genannten Werbeaussagen belegen lassen. Umweltaussagen direkt daneben konkret machen, bei einer Spitzenstellung Markt, Zeitraum und Quelle nennen. Was sich nicht belegen lässt, streichen.",
            en: "Find out what proves the named advertising claims. Make environmental claims specific right next to them, and name the market, the period and the source for a claim to the first place. Delete what cannot be proven.",
        },
        title: { de: "Werbeaussagen belegen", en: "Prove advertising claims" },
    },
];

export default legalSteps;
