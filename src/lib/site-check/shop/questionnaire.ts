import type { ShopAnswers } from "@/lib/site-check/shop/types";
import type { Locale } from "@/lib/site-check/types";

/**
 * The pre-flight questions of plan 006, step 1, as data: the owner answers them before the shop rules run. Each one is
 * about a fact that decides whether a rule applies (who is sold to, what, how the contract is made). The checker cannot
 * learn these from the pages. The ids are the keys of `ShopAnswers`.
 */

interface Option {
    text: Record<Locale, string>;
    value: string;
}

interface Question {
    id: keyof ShopAnswers;
    options: ReadonlyArray<Option>;
    text: Record<Locale, string>;
}

const YES_NO: ReadonlyArray<Option> = [
    { text: { de: "Ja", en: "Yes" }, value: "yes" },
    { text: { de: "Nein", en: "No" }, value: "no" },
    { text: { de: "Weiß nicht", en: "Not sure" }, value: "unknown" },
];

const questions: ReadonlyArray<Question> = [
    {
        id: "audience",
        options: [
            { text: { de: "Nur an Verbraucher", en: "Consumers only" }, value: "consumers" },
            { text: { de: "An Verbraucher und Unternehmen", en: "Consumers and businesses" }, value: "both" },
            { text: { de: "Nur an Unternehmen", en: "Businesses only" }, value: "businesses" },
            { text: { de: "Weiß nicht", en: "Not sure" }, value: "unknown" },
        ],
        text: {
            de: "An wen wird verkauft? Verbraucher sind Privatpersonen, die nicht für ihre gewerbliche oder berufliche Tätigkeit kaufen.",
            en: "Who is sold to? Consumers are private persons who do not buy for their trade or profession.",
        },
    },
    {
        id: "physicalGoods",
        options: YES_NO,
        text: { de: "Werden Waren verkauft, die geliefert werden?", en: "Are physical goods sold and delivered?" },
    },
    {
        id: "digitalContent",
        options: YES_NO,
        text: { de: "Werden digitale Inhalte verkauft, etwa Downloads oder Software?", en: "Is digital content sold, such as downloads or software?" },
    },
    {
        id: "services",
        options: YES_NO,
        text: { de: "Werden Dienstleistungen verkauft?", en: "Are services sold?" },
    },
    {
        id: "concludesOnline",
        options: YES_NO,
        text: {
            de: "Kommt der Vertrag online zustande, über einen Warenkorb, ein Buchungsformular oder eine Bestellseite, und nicht nur per E-Mail oder Telefon?",
            en: "Is the contract made online, through a cart, a booking form or an order page, and not only by e-mail or phone?",
        },
    },
    {
        id: "subscription",
        options: YES_NO,
        text: {
            de: "Gibt es Verträge mit laufender Zahlung, etwa ein Abo oder eine Mitgliedschaft, die online abgeschlossen werden können?",
            en: "Are there contracts with continuing payment, such as a subscription or a membership, that can be concluded online?",
        },
    },
    {
        id: "unitPrices",
        options: YES_NO,
        text: {
            de: "Werden Waren nach Gewicht, Volumen, Länge oder Fläche verkauft, etwa Lebensmittel, Flüssigkeiten oder Meterware?",
            en: "Are goods sold by weight, volume, length or area, such as food, liquids or goods by the metre?",
        },
    },
    {
        id: "reductions",
        options: YES_NO,
        text: {
            de: "Werden Preissenkungen beworben, etwa durchgestrichene Preise oder Rabattaktionen?",
            en: "Are price reductions advertised, such as struck-through prices or sales?",
        },
    },
];

export type { Option, Question };
export default questions;
