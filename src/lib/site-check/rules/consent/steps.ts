import { STEP } from "@/lib/site-check/rules/consent/shared";
import type { StepDefinition } from "@/lib/site-check/types";

/** The priority-list entries the consent findings point to with `stepKey`. They are listed in `steps.ts`. */
const consentSteps: StepDefinition[] = [
    {
        key: STEP.beforeClick,
        text: {
            de: "Skripte, Schriftarten und andere Inhalte von fremden Servern sowie Cookies und Speichereinträge erst laden, nachdem im Banner zugestimmt wurde, und bei Ablehnung gar nicht.",
            en: "Load scripts, fonts and other content from third-party servers, as well as cookies and storage entries, only after consent is given in the banner, and not at all after a refusal.",
        },
        title: { de: "Vor der Einwilligung nichts nachladen", en: "Load nothing before consent" },
    },
    {
        key: STEP.choiceDesign,
        text: {
            de: "Das Ablehnen auf der ersten Ebene des Banners anbieten, eindeutig benennen und neben dem Akzeptieren gleichwertig darstellen, und keinen Schalter vorab setzen.",
            en: "Offer rejecting on the first layer of the banner, name it clearly, show it as an equal alternative to accepting, and set no switch in advance.",
        },
        title: { de: "Auswahl im Banner gleichwertig gestalten", en: "Design the choice in the banner as equal" },
    },
    {
        key: STEP.withdrawal,
        text: {
            de: "Auf jeder Seite einen dauerhaft sichtbaren Weg anbieten, die Auswahl zu ändern, Impressum und Datenschutzerklärung nicht verdecken und die Ablehnung speichern, ohne eine Kennung zu setzen.",
            en: "Offer a permanently visible way to change the choice on every page, do not cover the imprint and the privacy policy, and remember a refusal without setting an identifier.",
        },
        title: { de: "Widerruf und erneute Abfrage prüfen", en: "Check withdrawal and asking again" },
    },
    {
        key: STEP.policyMatch,
        text: {
            de: "Banner und Datenschutzerklärung mit den tatsächlich geladenen Diensten abgleichen, sodass dieselben Anbieter genannt werden.",
            en: "Compare the banner and the privacy policy with the services that are actually loaded, so that they name the same providers.",
        },
        title: { de: "Banner, Datenschutzerklärung und Seite abgleichen", en: "Match banner, privacy policy and page" },
    },
    {
        key: STEP.signals,
        text: {
            de: "Entscheiden, ob die Seite das Signal Global Privacy Control beachten soll, und das Verhalten dazu festlegen.",
            en: "Decide whether the site should honour the Global Privacy Control signal and settle how it behaves.",
        },
        title: { de: "Umgang mit dem Signal Global Privacy Control klären", en: "Settle how to treat the Global Privacy Control signal" },
    },
    {
        key: STEP.informationCh,
        text: {
            de: "Auf der Seite angeben, was gespeichert oder verfolgt wird und wozu, und einen Weg anbieten, das abzulehnen. Klären, ob eine Bearbeitung unerwartet ist, mit hohem Risiko verbunden ist oder besonders schützenswerte Personendaten betrifft.",
            en: "State on the page what is stored or tracked and what for, and offer a way to refuse it. Find out whether a processing is unexpected, carries a high risk or concerns particularly sensitive personal data.",
        },
        title: { de: "Information und Ablehnen auf der Seite klären", en: "Settle information and refusal on the page" },
    },
];

export default consentSteps;
