import type { Locale } from "@/lib/site-check/types";

/**
 * The questions to put to the site owner before or after the run, and the place in the law each answer touches. They are
 * data for the report to show. A scan cannot answer them, and the report never says that the BFSG applies or does not:
 * it says which hook an answer touches. Statute references are language-neutral; the texts are in both languages.
 * Source: `notes/law-sources/accessibility.md`, section 7, read 2026-11-27.
 */

interface ScopeQuestion {
    /** The statute paragraphs the answer touches, as cited in the research note. */
    hook: string;
    id: string;
    question: Record<Locale, string>;
    /** One sentence on what the answer bears on, without a verdict. */
    touches: Record<Locale, string>;
}

/** The one line that states the standard. It is part of every result; the English text is fixed word for word. */
const STANDARD_LINE: Record<Locale, string> = {
    de: "Weder das BFSG noch die zugehörige Verordnung nennt einen Standard. Nach § 4 BFSG wird die Erfüllung der Anforderungen vermutet, wenn harmonisierte Normen eingehalten werden, deren Fundstellen im Amtsblatt der Europäischen Union veröffentlicht sind. Diese Prüfung nimmt WCAG 2.1 AA als Grundlage.",
    en: "Neither the BFSG nor its ordinance names a standard. Under § 4 BFSG, conformity with the requirements is presumed where harmonised standards are met whose references are published in the Official Journal of the European Union. This check uses WCAG 2.1 AA as its baseline.",
};

const SCOPE_QUESTIONS: ReadonlyArray<ScopeQuestion> = [
    {
        hook: "BFSG § 2 Nr. 4, BGG § 12a",
        id: "operator",
        question: {
            de: "Wer betreibt die Website, und ist der Betreiber eine öffentliche Stelle?",
            en: "Who operates the site, and is the operator a public body?",
        },
        touches: {
            de: "Berührt, wer als Dienstleistungserbringer in Betracht kommt. Für öffentliche Stellen des Bundes enthalten BGG § 12a und BITV 2.0 eigene Regeln.",
            en: "Touches who counts as a service provider. For federal public bodies, BGG § 12a and BITV 2.0 contain rules of their own.",
        },
    },
    {
        hook: "BFSG § 1 Abs. 3, § 2 Nr. 16",
        id: "consumers",
        question: {
            de: "Richtet sich das Angebot an Verbraucher oder nur an Geschäftskunden?",
            en: "Is the offer aimed at consumers, or only at business customers?",
        },
        touches: {
            de: "Berührt § 1 Abs. 3 BFSG, der Dienstleistungen für Verbraucher nennt.",
            en: "Touches § 1 Abs. 3 BFSG, which names services for consumers.",
        },
    },
    {
        hook: "BFSG § 1 Abs. 3 Nr. 5, § 2 Nr. 26",
        id: "online-contract",
        question: {
            de: "Kommt über die Website ein Vertrag zustande, etwa durch einen Kauf, eine Buchung oder ein Abonnement, oder informiert sie nur?",
            en: "Is a contract concluded through the site, such as a purchase, a booking or a subscription, or does it only inform?",
        },
        touches: {
            de: "Berührt die Dienstleistungen im elektronischen Geschäftsverkehr, die im Hinblick auf den Abschluss eines Verbrauchervertrags erbracht werden.",
            en: "Touches services in electronic commerce that are provided with a view to concluding a consumer contract.",
        },
    },
    {
        hook: "BFSG § 1 Abs. 3 Nr. 1 bis 4",
        id: "service-kind",
        question: {
            de: "Handelt es sich um Verkehr, Bankdienstleistungen, E-Books oder Telekommunikation?",
            en: "Is it a transport, banking, e-book or telecommunications service?",
        },
        touches: {
            de: "Berührt die weiteren Dienstleistungen in § 1 Abs. 3 Nr. 1 bis 4 BFSG.",
            en: "Touches the other services listed in § 1 Abs. 3 Nr. 1 to 4 BFSG.",
        },
    },
    {
        hook: "BFSG § 2 Nr. 17, § 3 Abs. 3",
        id: "size",
        question: {
            de: "Wie viele Personen sind beschäftigt, und wie hoch sind Jahresumsatz und Jahresbilanzsumme?",
            en: "How many people are employed, and what are the annual turnover and the balance-sheet total?",
        },
        touches: {
            de: "Berührt die Ausnahme für Kleinstunternehmen, die Dienstleistungen anbieten (weniger als zehn Personen und höchstens 2 Millionen Euro Umsatz oder Bilanzsumme).",
            en: "Touches the exemption for micro-enterprises that offer services (fewer than ten people and at most 2 million euro in turnover or balance sheet).",
        },
    },
    {
        hook: "BFSG § 1 Abs. 3 und 4",
        id: "archive-and-third-party",
        question: {
            de: "Seit wann wird die Dienstleistung angeboten, und gibt es Archivinhalte, ältere Medien, Karten oder Inhalte Dritter?",
            en: "Since when is the service offered, and are there archive content, older media, maps or third-party content?",
        },
        touches: {
            de: "Berührt die Inhalte, die § 1 Abs. 4 Nr. 1 bis 5 BFSG ausnimmt.",
            en: "Touches the content that § 1 Abs. 4 Nr. 1 to 5 BFSG leaves out.",
        },
    },
    {
        hook: "BFSG §§ 16 und 17, Anlage 4",
        id: "assessment",
        question: {
            de: "Wird eine grundlegende Veränderung oder eine unverhältnismäßige Belastung geltend gemacht, und liegt die Beurteilung schriftlich vor und wurde gemeldet?",
            en: "Is a fundamental alteration or a disproportionate burden relied on, and is the assessment written down and notified?",
        },
        touches: {
            de: "Berührt die Beurteilungs- und Meldepflichten nach den §§ 16 und 17 BFSG.",
            en: "Touches the duties to assess and to notify under §§ 16 and 17 BFSG.",
        },
    },
    {
        hook: "BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1",
        id: "information-location",
        question: {
            de: "Wo sind die Informationen nach Anlage 3 veröffentlicht, und ist dort die zuständige Marktüberwachungsbehörde genannt?",
            en: "Where is the information under Anlage 3 published, and is the competent market-surveillance authority named there?",
        },
        touches: {
            de: "Berührt die Informationspflicht des Dienstleistungserbringers. Die Prüfung sucht diese Seite und prüft, ob sie erreichbar ist.",
            en: "Touches the provider's duty to inform. The check looks for this page and checks whether it can be reached.",
        },
    },
    {
        hook: "BFSG § 2 Nr. 22",
        id: "authority",
        question: {
            de: "In welchem Bundesland liegt der Sitz, und welche Behörde ist dort für die Marktüberwachung zuständig?",
            en: "In which federal state is the business based, and which authority is responsible there for market surveillance?",
        },
        touches: {
            de: "Berührt die Zuständigkeit, die das BFSG dem Landesrecht überlässt.",
            en: "Touches the responsibility that the BFSG leaves to state law.",
        },
    },
    {
        hook: "BFSG Anlage 1 Nr. 2 b)",
        id: "service-flows",
        question: {
            de: "Welche Seiten gehören zu den wichtigen Abläufen, etwa Anmeldung, Suche, Bestellung oder Formulare?",
            en: "Which pages belong to the key flows, such as login, search, checkout or forms?",
        },
        touches: {
            de: "Berührt die Stichprobe der Behörde. Diese Prüfung liest nur Seiten, die ohne Anmeldung und ohne Kauf erreichbar sind.",
            en: "Touches the authority's sample. This check reads only pages that can be reached without logging in or buying.",
        },
    },
];

export type { ScopeQuestion };
export { SCOPE_QUESTIONS, STANDARD_LINE };
