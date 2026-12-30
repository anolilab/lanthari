import type { I18n, MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

interface FaqEntry {
    answer: ReadonlyArray<MessageDescriptor>;
    /** The answer while the paid plans cannot be bought, where it differs. */
    answerLater?: ReadonlyArray<MessageDescriptor>;
    question: MessageDescriptor;
}

const FAQ: ReadonlyArray<FaqEntry> = [
    {
        answer: [
            msg`Geprüft wird, was sich von außen beobachten lässt: Cookie-Banner, Impressum und Datenschutzerklärung, Barrierefreiheit, Shop-Pflichten sowie Suche und Technik.`,
            msg`Nicht geprüft wird, ob etwas im Einzelfall ein Rechtsverstoß ist.`,
        ],
        question: msg`Was wird geprüft, und was nicht?`,
    },
    {
        answer: [
            msg`Die einmalige Prüfung ohne Konto läuft für jede öffentlich erreichbare Website; sie ruft nur öffentlich erreichbare Seiten auf und meldet sich nirgends an. Regelmäßige Prüfungen gibt es nur für Websites, deren Domain du bestätigt hast, per DNS-Eintrag, Datei oder Meta-Tag.`,
        ],
        question: msg`Welche Websites lassen sich prüfen?`,
    },
    {
        answer: [msg`Meist ein bis zwei Minuten. Für die einmalige Prüfung gibst du nur die Adresse ein, ein Konto brauchst du dafür nicht.`],
        question: msg`Wie lange dauert eine Prüfung?`,
    },
    {
        answer: [
            msg`Die einmalige Prüfung ohne Konto ist kostenlos. Für regelmäßige Prüfungen gibt es Pläne, ihre Preise stehen weiter oben auf dieser Seite.`,
        ],
        answerLater: [
            msg`Die einmalige Prüfung ohne Konto ist kostenlos. Der Plan Free ist es auch: Er prüft eine Website jeden Monat. Pro und Agency kommen später, ihr Umfang und die geplanten Preise stehen weiter oben auf dieser Seite.`,
        ],
        question: msg`Was kostet Lanthari?`,
    },
    {
        answer: [
            msg`Nein. Lanthari beschreibt, was beobachtet wurde, und nennt die Grundlage, auf die sich die Beobachtung stützt. Ob daraus im Einzelfall ein Problem folgt, beurteilt eine Fachperson.`,
        ],
        question: msg`Ist das eine Rechtsberatung?`,
    },
    {
        answer: [
            msg`Für den Verlauf speichert Lanthari die Adressen deiner Websites, die Ergebnisse jedes Laufs und die Mitglieder deiner Organisation. Die einmalige Prüfung läuft ohne Konto; ihr Ergebnis bleibt sieben Tage unter einem Link abrufbar. Einzelheiten stehen in der Datenschutzerklärung.`,
        ],
        question: msg`Was passiert mit meinen Daten?`,
    },
];

/** The start page's questions, with the answers that hold while the paid plans are, or are not yet, on sale. */
export const faqItems = (paidPlansOnSale: boolean): ReadonlyArray<Pick<FaqEntry, "answer" | "question">> =>
    FAQ.map(({ answer, answerLater, question }) => ({ answer: paidPlansOnSale ? answer : (answerLater ?? answer), question }));

/** The questions and answers of a page as `FAQPage` structured data for search engines, in the visitor's language. */
export const faqPageJsonLd = (i18n: I18n, items: ReadonlyArray<{ answer: ReadonlyArray<MessageDescriptor>; question: MessageDescriptor }>): Record<string, unknown> => ({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
        "@type": "Question",
        acceptedAnswer: { "@type": "Answer", text: item.answer.map((paragraph) => i18n._(paragraph)).join(" ") },
        name: i18n._(item.question),
    })),
});

/** The start page's questions and answers as structured data. */
export const faqJsonLd = (i18n: I18n, paidPlansOnSale: boolean): Record<string, unknown> => faqPageJsonLd(i18n, faqItems(paidPlansOnSale));
