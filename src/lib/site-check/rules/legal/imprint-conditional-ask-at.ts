import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, onPage } from "@/lib/site-check/rules/legal/shared";
import { ecg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The details of ECG § 5 Abs. 1 Z 4 to 7 that depend on the provider: the register number and court, the supervisory authority, the chamber or
 * professional body, the VAT identification number. Each has a word or a shape the imprint would carry, searched in the text. The words are ours: the
 * Act names the details, not the words a page uses for them. A detail the text already shows is not asked about, so the question names only the rest.
 */
const REGISTER_NUMBER = /(?<![\p{L}\p{N}])FN\s?\d{1,7}\s?[a-z](?![\p{L}\p{N}])/u;
const VAT_ID = /(?<![\p{L}\p{N}])ATU\s?\d{8}(?!\d)/u;

const REGISTER_WORD = /firmenbuch/i;
const SUPERVISION_WORD = /aufsichtsbehörde|behördliche aufsicht/i;
/** Not at a word edge: the chamber is usually named in a compound, such as Wirtschaftskammer. */
const CHAMBER_WORD = /kammer|berufsverband|berufsbezeichnung|innung/i;
const VAT_WORD = /(?<![\p{L}\p{N}])uid(?![\p{L}])|umsatzsteuer-identifikationsnummer/iu;

const DETAILS: ReadonlyArray<{ isShown: (text: string) => boolean; item: string }> = [
    { isShown: (text) => REGISTER_NUMBER.test(text) || REGISTER_WORD.test(text), item: "Z 4" },
    { isShown: (text) => SUPERVISION_WORD.test(text), item: "Z 5" },
    { isShown: (text) => CHAMBER_WORD.test(text), item: "Z 6" },
    { isShown: (text) => VAT_ID.test(text) || VAT_WORD.test(text), item: "Z 7" },
];

const imprintConditionalAskAtRule: RuleDefinition<LegalInput> = {
    basis: [ecg5(" Z 4 bis 7")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const open = DETAILS.filter((detail) => !detail.isShown(page.text)).map((detail) => detail.item);

            return open.length === 0 ? undefined : ask({ items: open.join(", "), url: page.url });
        }),
    fix: {
        change: {
            de: "Klären, ob eine Firmenbuchnummer mit Firmenbuchgericht, eine zuständige Aufsichtsbehörde, eine Kammer oder ein Berufsverband mit Berufsbezeichnung und Berufsrecht oder eine Umsatzsteuer-Identifikationsnummer besteht, und die zutreffenden Angaben im Impressum ergänzen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether there is a register number with register court, a competent supervisory authority, a chamber or professional body with professional title and professional rules, or a VAT identification number, and add the matching details to the imprint. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Das Impressum enthält die Angaben, die auf den Anbieter zutreffen, oder es ist dokumentiert, dass keine zutreffen.",
            en: "The imprint contains the details that apply to the provider, or it is documented that none apply.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-conditional-ask-at",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "ECG § 5 Abs. 1 Z 4 bis 7 nennen Angaben zur Firmenbuchnummer und zum Firmenbuchgericht (Z 4, sofern vorhanden), zur zuständigen Aufsichtsbehörde (Z 5, soweit die Tätigkeit einer behördlichen Aufsicht unterliegt), zu Kammer, Berufsverband und Berufsbezeichnung (Z 6, bei gewerbe- oder berufsrechtlichen Vorschriften) und zur Umsatzsteuer-Identifikationsnummer (Z 7, sofern vorhanden). Auf `{url}` wurde zu {items} kein Hinweis gefunden. Ob die Angabe nötig ist, lässt sich aus dem Seitentext nicht erkennen.",
            recommendation: ["Klären, ob diese Angaben auf den Anbieter zutreffen, und sie dann im Impressum ergänzen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Frage zu den Angaben, die nur für bestimmte Anbieter gelten",
        },
        en: {
            observation:
                "ECG § 5(1) items 4 to 7 name details of the register number and register court (item 4, if available), the competent supervisory authority (item 5, where the activity is subject to official supervision), chamber, professional body and professional title (item 6, for providers subject to trade or professional rules) and the VAT identification number (item 7, if available). No hint of {items} was found on `{url}`. The page text cannot show whether the detail is needed.",
            recommendation: ["Find out whether these details apply to the provider and add them to the imprint if so.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Question about the details that apply to certain providers only",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "low",
    stepKey: "legal-imprint-at",
};

export default imprintConditionalAskAtRule;
