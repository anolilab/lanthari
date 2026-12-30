import { truncateQuote } from "@/lib/site-check/message";
import { emailsIn, linkedContacts, phonesIn } from "@/lib/site-check/rules/seo/contact";
import type { ParsedHtml } from "@/lib/site-check/scan/html";

/**
 * The German keyword module of the imprint and privacy rules. Every function answers one question about plain text: is
 * a word or a shape there. None of them judges whether a statement is correct or complete; a rule that uses them says
 * "found" or "not found by text search" and that this is a keyword check. This is the part of the checker most likely
 * to give false positives, so the patterns are kept in one place and are easy to read.
 */

const NOT_A_LETTER = String.raw`(?<![\p{L}\p{N}])`;
const NOT_FOLLOWED_BY_LETTER = String.raw`(?![\p{L}\p{N}])`;

/** A word of the list, as a prefix at a word boundary, so "Rechtsanwälte" matches "rechtsanwält". Lower-case input. */
const hasWord = (text: string, words: ReadonlyArray<string>): boolean => {
    const lower = text.toLowerCase();

    return words.some((word) => new RegExp(`${NOT_A_LETTER}${word.replaceAll(".", String.raw`\.`)}`, "u").test(lower));
};

/** The words of the text that begin with one of the stems, as they are written there, each once. */
const wordsFound = (text: string, words: ReadonlyArray<string>): string[] => {
    const found = new Set<string>();

    for (const word of words) {
        const match = new RegExp(String.raw`${NOT_A_LETTER}${word.replaceAll(".", String.raw`\.`)}[\p{L}-]*`, "iu").exec(text);

        if (match) {
            found.add(match[0]);
        }
    }

    return [...found];
};

/** A match with up to 60 characters before and after it. */
const surroundings = (text: string, match: RegExpExecArray): string => text.slice(Math.max(0, match.index - 60), match.index + match[0].length + 60);

/** A short quote of the text around the first match of a pattern, for a finding. */
const quoteAround = (text: string, pattern: RegExp): string | undefined => {
    const match = pattern.exec(text);

    return match ? truncateQuote(surroundings(text, match)) : undefined;
};

// ---------------------------------------------------------------------------------------------------------------------
// Imprint: DDG § 5 Abs. 1
// ---------------------------------------------------------------------------------------------------------------------

interface LegalForm {
    /** True when the form is a legal person, so the statute asks for the representative. */
    isLegalPerson: boolean;
    /** True when a register entry is expected for the form. */
    isRegistered: boolean;
    label: string;
    pattern: RegExp;
}

/** Legal forms by their usual suffix. Case matters for the short ones: "AG" is a form, "ag" is part of a word. */
const LEGAL_FORMS: ReadonlyArray<LegalForm> = [
    { isLegalPerson: true, isRegistered: true, label: "GmbH & Co. KG", pattern: /gmbh\s*&\s*co\.?\s*kg/i },
    { isLegalPerson: true, isRegistered: true, label: "gGmbH", pattern: new RegExp(`${NOT_A_LETTER}gGmbH${NOT_FOLLOWED_BY_LETTER}`, "u") },
    { isLegalPerson: true, isRegistered: true, label: "GmbH", pattern: new RegExp(`${NOT_A_LETTER}GmbH${NOT_FOLLOWED_BY_LETTER}`, "iu") },
    { isLegalPerson: true, isRegistered: true, label: "UG", pattern: new RegExp(`${NOT_A_LETTER}UG${NOT_FOLLOWED_BY_LETTER}|unternehmergesellschaft`, "u") },
    { isLegalPerson: true, isRegistered: true, label: "KGaA", pattern: new RegExp(`${NOT_A_LETTER}KGaA${NOT_FOLLOWED_BY_LETTER}`, "iu") },
    { isLegalPerson: true, isRegistered: true, label: "AG", pattern: new RegExp(`${NOT_A_LETTER}AG${NOT_FOLLOWED_BY_LETTER}`, "u") },
    { isLegalPerson: true, isRegistered: true, label: "SE", pattern: new RegExp(`${NOT_A_LETTER}SE${NOT_FOLLOWED_BY_LETTER}`, "u") },
    {
        isLegalPerson: true,
        isRegistered: true,
        label: "eG",
        pattern: new RegExp(`${NOT_A_LETTER}eG${NOT_FOLLOWED_BY_LETTER}|eingetragene genossenschaft`, "u"),
    },
    { isLegalPerson: true, isRegistered: true, label: "e.V.", pattern: /(?<!\p{L})e\.\s?V\./u },
    { isLegalPerson: false, isRegistered: true, label: "e.K.", pattern: /(?<!\p{L})e\.\s?K\./u },
    { isLegalPerson: false, isRegistered: true, label: "OHG", pattern: new RegExp(`${NOT_A_LETTER}OHG${NOT_FOLLOWED_BY_LETTER}`, "iu") },
    { isLegalPerson: false, isRegistered: true, label: "KG", pattern: new RegExp(`${NOT_A_LETTER}KG${NOT_FOLLOWED_BY_LETTER}`, "u") },
    { isLegalPerson: false, isRegistered: true, label: "PartG", pattern: new RegExp(`${NOT_A_LETTER}PartG${NOT_FOLLOWED_BY_LETTER}`, "u") },
    { isLegalPerson: false, isRegistered: false, label: "GbR", pattern: new RegExp(`${NOT_A_LETTER}GbR${NOT_FOLLOWED_BY_LETTER}`, "iu") },
];

/** A postcode and a city. A run of digits that is part of a longer number (a VAT id, a register number) is not one. */
const POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:D-|DE-)?\d{5}[\s-]+\p{Lu}\p{L}+/gu;
/** The same with an Austrian postcode, which has four digits. */
const AUSTRIAN_POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:A-|AT-)?\d{4}\s+\p{Lu}\p{L}+/gu;
/** A house number (or a range, or a letter) with up to three more parts (staircase, door: `12/3/5`, `12-14/3/5`) and a separator, at the end of the text before a postcode. */
const HOUSE_NUMBER_AT_END = /[\s-]\d{1,4}\s?[a-z]?(?:\s?[-–/]\s?\d{1,4}[a-z]?){0,3}(?:\s[a-z]\d{1,2})?\s?[,·|–-]?\s?$/iu;
/** The same with a short line between the street and the postcode ("Musterstraße 5 Haus Nord 80331 Musterstadt"), for words that are a street by their ending only. */
const STREET_AND_LINE_AT_END = /(?:stra(?:ß|ss)e|str\.?|weg|platz|allee|gasse|ring|damm|ufer|markt|chaussee),?\s\d{1,4}\s?[a-z]?[\s,·|–-]{1,3}[^\d]{1,40}$/iu;
const STREET_WORD_AT_END = /\p{L}[\p{L}.-]{1,40},?$/u;
/** The longest stretch before a postcode that is searched for a street. A bounded window keeps the search linear in the text. */
const STREET_WINDOW = 120;

/** A year, or a range of years, after a copyright sign: "© 2025 Muster GmbH" has the shape of a four-digit postcode and a city. */
const COPYRIGHT_BEFORE = /(?:©|\(c\)|copyright)\s*(?:\d{4}\s*[-–]\s*)?$/iu;

const isCopyrightYear = (text: string, index: number): boolean => COPYRIGHT_BEFORE.test(text.slice(Math.max(0, index - 24), index));

const isStreetBefore = (text: string, postcodeAt: number): boolean => {
    const window = text.slice(Math.max(0, postcodeAt - STREET_WINDOW), postcodeAt);
    const number = HOUSE_NUMBER_AT_END.exec(window);

    return (number !== null && STREET_WORD_AT_END.test(window.slice(0, number.index))) || STREET_AND_LINE_AT_END.test(window);
};

/** The same with a Swiss postcode, which has four digits too. */
const SWISS_POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:CH-)?\d{4}\s+\p{Lu}\p{L}+/gu;

const POSTCODES = { at: AUSTRIAN_POSTCODE_AND_CITY, ch: SWISS_POSTCODE_AND_CITY, de: POSTCODE_AND_CITY } as const;

/** Where the first street with a number, a four-digit postcode and a city stands. A provider in Austria or Switzerland can be asked about under German law, and the address is there. */
const FOUR_DIGIT_POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:(?:A|AT|CH)\s?-\s?)?\d{4}\s+\p{Lu}\p{L}+/gu;
/** Words before a number that is no house number: the four digits after it belong to a phone or register number, or to the opening hours. */
const NO_STREET = /(?:^|[\s(])(?:tel|telefon|fon|phone|mobil|handy|fax|telefax|nr|nummer|hra|hrb|fn|konto|blz|seit|von|bis|ab)[.:]?\s\d{1,4}[^\d]{0,3}$/iu;

const foreignAddressAt = (text: string): number | undefined =>
    [...text.matchAll(FOUR_DIGIT_POSTCODE_AND_CITY)].find(
        ({ index }) => !isCopyrightYear(text, index) && isStreetBefore(text, index) && !NO_STREET.test(text.slice(Math.max(0, index - 40), index)),
    )?.index;

/** True when the text holds a street with a number followed by a postcode and a city. The postcode is German (five digits) unless `postcode` says Austrian or Swiss (four). */
const hasPostalAddress = (text: string, parsed: ParsedHtml, postcode: "at" | "ch" | "de" = "de"): boolean => {
    let hasPostcode = false;

    for (const match of text.matchAll(POSTCODES[postcode])) {
        if (isCopyrightYear(text, match.index)) {
            continue;
        }

        if (isStreetBefore(text, match.index)) {
            return true;
        }

        hasPostcode = true;
    }

    return (parsed.hasAddressElement && hasPostcode) || (postcode === "de" && foreignAddressAt(text) !== undefined);
};

const OBFUSCATED_EMAIL = /[\w.+-]{1,64}\s?(?:\[at\]|\(at\)|\[ät\]|\(ät\)|\{at\})\s?[\w.-]{1,64}\s?(?:\.|[([{](?:punkt|dot)[)\]}])\s?\p{L}{2,}/iu;

/** A host that hides addresses from crawlers leaves this text and a link to its own decoding path behind. */
const HIDDEN_EMAIL = /\[email\s*protected\]/iu;
const HIDDEN_EMAIL_PATH = "/cdn-cgi/l/email-protection";

/** An e-mail address in a text, also one that is written or replaced to keep crawlers from reading it. */
const showsEmail = (text: string): boolean => emailsIn(text).length > 0 || OBFUSCATED_EMAIL.test(text) || HIDDEN_EMAIL.test(text);

const hasEmail = (text: string, parsed: ParsedHtml): boolean =>
    showsEmail(text) || linkedContacts(parsed, "mailto:").length > 0 || parsed.anchors.some((anchor) => anchor.href.includes(HIDDEN_EMAIL_PATH));

const PHONE_START = /^[+0(]/;
const LEADING_PUNCTUATION = /^[\s./-]+/;
const DATE_SHAPE = /^\d{1,2}\.\d{1,2}\.\d{2,4}$/;

/** A phone number starts with a plus, a zero or a bracket; this keeps a VAT id, a register number and a date out. */
const hasPhone = (text: string, parsed: ParsedHtml): boolean =>
    phonesIn(text).some((run) => {
        const number = run.replace(LEADING_PUNCTUATION, "");

        return PHONE_START.test(number) && !DATE_SHAPE.test(number);
    }) || linkedContacts(parsed, "tel:").length > 0;

const FORM_ELEMENT = /<form[\s>]/i;
const CONTACT_FORM_WORDS = ["kontaktformular", "contact form", "kontaktieren sie uns über"];

/** A form element or the words for one. A form that a script builds after loading is not seen. */
const hasContactForm = (page: { body: string }, text: string): boolean => FORM_ELEMENT.test(page.body) || hasWord(text, CONTACT_FORM_WORDS);

/** A German register number, or an Austrian one (`FN 123456 a`). */
const REGISTER_ABBREVIATION =
    /\b(?:HRA|HRB|GnR|GenR(?:eg)?|PR|VR)\s?(?:Nr\.?\s?)?\d{1,7}\b|\bFN\s?\d{1,6}\s?[a-z]\b|\bAbt(?:eilung|\.)\s?[AB]\s?(?:Nr\.?\s?)?\d{2,7}\b|[Ff]irmenbuch(?:nummer|-?[Nn]r\.?)\s?:?\s?(?:FN\s?)?\d{4,6}/;
const REGISTER_WORD = /(?:handels)?registernummer\s?:?\s?\d{1,12}/i;

const hasRegisterNumber = (text: string): boolean => REGISTER_ABBREVIATION.test(text) || REGISTER_WORD.test(text);

/** How far around the provider's address its name is looked for. */
const PROVIDER_BEFORE = 400;
const PROVIDER_AFTER = 80;
/** A company that is named for another reason: the insurer of a law firm, the host of the site. */
const THIRD_PARTY_FORM = /(?:versicherung|versicherer|hosting|hoster|realisierung|umsetzung|webdesign|©|foto|bild)[^.]{0,60}$/iu;

/** Where the first street with a postcode and a city stands: in an imprint, the provider's own address. */
const firstAddressAt = (text: string): number | undefined => {
    const german = [...text.matchAll(POSTCODE_AND_CITY)].find((match) => isStreetBefore(text, match.index))?.index;
    const foreign = foreignAddressAt(text);

    return german === undefined || foreign === undefined ? (german ?? foreign) : Math.min(german, foreign);
};

/**
 * The legal forms of the provider: the ones named around the first address of the text. An imprint names other companies too (an insurer, a host, a
 * photographer), and the duties of a legal form are not theirs. Without an address the whole text counts, except for a form that follows such a mention.
 */
const legalFormsIn = (text: string): LegalForm[] => {
    const at = firstAddressAt(text);
    const near = at === undefined ? text : text.slice(Math.max(0, at - PROVIDER_BEFORE), at + PROVIDER_AFTER);

    return LEGAL_FORMS.filter((form) => {
        const match = form.pattern.exec(near);

        return match !== null && !THIRD_PARTY_FORM.test(near.slice(Math.max(0, match.index - 80), match.index));
    });
};

const REPRESENTATIVE_WORDS = [
    "geschäftsführ",
    "vorstand",
    "inhaber",
    "gesellschafter",
    "vertreten durch",
    "vertretungsberechtigt",
    "gesetzlicher vertreter",
    "gesetzliche vertreter",
    "represented by",
    "managing director",
];

const hasRepresentative = (text: string): boolean => hasWord(text, REPRESENTATIVE_WORDS);

const VAT_ID = /(?<![\p{L}\p{N}])DE(?:\s?\d){9}(?!\s?\d)/gu;
const W_ID_LABEL = /wirtschafts-?identifikationsnummer|W-?IdNr/i;

/** `DE` and nine digits or the letter X, in any grouping. An IBAN and a packaging register number are longer and do not match. */
const VAT_ID_SHAPE = /(?<![\p{L}\p{N}])DE[\s-]?(?:[\dXx][\s.]?){8}[\dXx](?![\p{L}\p{N}])/gu;
/** One character nine times, or the digits in order. None of these numbers has a valid check digit, so none belongs to a company. */
const PLACEHOLDER_DIGITS = /^(?:([\dX])\1{8}|012345678|123456789|987654321)$/iu;

const isPlaceholder = (vatId: string): boolean => PLACEHOLDER_DIGITS.test(vatId.slice(2).replaceAll(/[\s.-]/gu, ""));

/** A number from a template that stands where the VAT id belongs, as it is written there. */
const vatIdPlaceholder = (text: string): string | undefined => (text.match(VAT_ID_SHAPE) ?? []).find((vatId) => isPlaceholder(vatId));

/** The label of a German VAT id, in the spellings imprints use. */
const VAT_LABEL = /(?<!\p{L})(?:umsatzsteuer|ust\.?)[\s-]{0,3}id(?:entifikations?|ent)?\.?[\s-]{0,3}(?:nummer|nr\.?)?(?!\p{L})/giu;
/** "Steuernummer / USt-IdNr.": one label for two numbers, so the number behind it can be the tax number. */
const TAX_NUMBER_BEFORE = /(?:steuer-?\s?(?:nummer|nr\.?)|st\.?-?\s?nr\.?)\s?(?:[/,&(]|und|oder|bzw\.?)\s?$/iu;
/** What stands between the label and its number: punctuation and the paragraph that provides for the number. Any other word ends the search. */
const VAT_LABEL_GAP = /^(?:[\s:.,()–-]|gemäß|gem(?!ä)|nach|laut|des|der|lautet|ist|§|27\s?a|umsatzsteuergesetz(?:es)?|ustg){0,30}/iu;
/** `DE` and nine digits in any grouping. More digits after a space belong to the next detail. */
const VAT_ID_COMPLETE = /^DE[\s.:-]{0,2}\d(?:[\s./-]?\d){8}(?!\d)/iu;
/** Seven to thirteen digits in one run or in groups, with `DE` or without. Without it a zero in front is more likely a telephone number. */
const VAT_ID_CANDIDATE = /^(?:DE[\s.:-]{0,2}(?=\d)|(?=[1-9]))(?:\d{7,13}|\d(?:[\s./-]?\d){6,12})(?![\p{L}\d])/iu;

/** The number after the label of the VAT id when it is not `DE` and nine digits, as it is written there. A tax number in the wrong place is one too. */
const vatIdMalformed = (text: string): string | undefined => {
    for (const label of text.matchAll(VAT_LABEL)) {
        if (TAX_NUMBER_BEFORE.test(text.slice(Math.max(0, label.index - 25), label.index))) {
            continue;
        }

        const after = text.slice(label.index + label[0].length, label.index + label[0].length + 120).replace(VAT_LABEL_GAP, "");
        const number = VAT_ID_COMPLETE.test(after) ? undefined : VAT_ID_CANDIDATE.exec(after)?.[0];

        if (number !== undefined) {
            return number;
        }
    }

    return undefined;
};

/** The VAT id of a provider in another country: Austria, the Netherlands (also without the country), Switzerland, or two letters and at least seven digits after a label. */
const FOREIGN_VAT_ID = /(?<![\p{L}\p{N}])(?:ATU(?:\s?\d){8}|(?:NL\s?)?\d{9}B\d{2}|CHE-?\d{3}\.?\d{3}\.?\d{3})(?![\p{L}\p{N}])/u;
const LABELLED_VAT_ID = /(?:[Uu]msatzsteuer-?\s?[Ii]d|[Uu][Ss][Tt]\.?-?\s?[Ii][Dd]|UID|VAT).{0,70}?(?<![\p{L}\p{N}])(?!DE)[A-Z]{2}\s?[A-Z\d]{0,2}\d{7,12}/u;
/** A provider that charges no VAT as a small business says so where the number would stand. */
const SMALL_BUSINESS = /kleinunternehmer|§\s?19\s(?:Abs(?:\.|atz)\s?1\s)?UStG/iu;

const isSmallBusiness = (text: string): boolean => SMALL_BUSINESS.test(text);

/** "Eine Umsatzsteuer-Identifikationsnummer liegt nicht vor": the question is answered. */
const NO_VAT_ID = /(?:umsatzsteuer-?identifikationsnummer|ust\.?-?\s?id)[^.:]{0,80}(?:liegt nicht vor|nicht vorhanden|besteht nicht|wurde nicht)/iu;

/** A VAT id (`DE` and nine digits, no placeholder, or another country's) or a mention of the business identification number. */
const hasTaxId = (text: string): boolean =>
    NO_VAT_ID.test(text) ||
    (text.match(VAT_ID) ?? []).some((vatId) => !isPlaceholder(vatId)) ||
    FOREIGN_VAT_ID.test(text) ||
    LABELLED_VAT_ID.test(text) ||
    W_ID_LABEL.test(text);

/** Words that hint at an activity for which DDG § 5 Abs. 1 Nr. 3, 5 or 8 may ask for more. Prefixes, lower case. */
const SECTOR_WORDS = [
    "rechtsanwält",
    "rechtsanwalt",
    "steuerberat",
    "wirtschaftsprüf",
    "zahnarzt",
    "zahnärzt",
    "arzt",
    "ärztin",
    "ärzte",
    "psychotherapeut",
    "heilpraktiker",
    "apotheker",
    "tierarzt",
    "tierärzt",
    "architekt",
    "notar",
    "makler",
    "versicherungsvermittl",
    "versicherungsmakler",
    "finanzanlagenvermittl",
    "gaststätte",
    "pflegedienst",
    "mediathek",
    "video on demand",
    "video-on-demand",
    "streaming",
];

/** Words that a regulated profession or an authorised activity usually comes with. */
const FOLLOW_UP_WORDS = ["kammer", "berufsbezeichnung", "berufsrechtlich", "aufsichtsbehörde", "zuständige aufsicht"];

/** A profession in a picture credit or in the name of a template says nothing about the provider. */
const CREDIT = /(?:foto|bild(?:nachweis|quelle)?|muster|vorlage|generator|unsplash|adobe ?stock|quelle)[^.]{0,80}/giu;

/** Where the imprint ends on a page that goes on with the disclaimer and the privacy policy. */
const IMPRINT_END = /haftung für inhalte|haftungsausschluss|disclaimer|datenschutzerklärung|datenschutz auf einen blick|art\. 6 (?:abs\.|i )/iu;
const IMPRINT_BEFORE = 600;
const IMPRINT_LENGTH = 3000;

/**
 * What an imprint says about its provider: without the header, navigation and footer of the page, when that leaves a text, around the first address and up to
 * the disclaimer or the policy that follows on the same page, and without credits. "An einen Arzt, ein Krankenhaus" is a phrase of a policy, not a profession.
 */
const ownText = (parsed: ParsedHtml): string => {
    const text = parsed.mainText.length >= 150 ? parsed.mainText : parsed.text;
    const at = firstAddressAt(text);
    const near = at === undefined ? text : text.slice(Math.max(0, at - IMPRINT_BEFORE), at + IMPRINT_LENGTH);
    const from = at === undefined ? 200 : Math.min(at, IMPRINT_BEFORE);
    const end = near.slice(from).search(IMPRINT_END);

    return (end === -1 ? near : near.slice(0, from + end)).replaceAll(CREDIT, " ");
};

const sectorWordsIn = (text: string): string[] => wordsFound(text, SECTOR_WORDS);
const followUpWordsIn = (text: string): string[] => wordsFound(text, FOLLOW_UP_WORDS);

/** The details a trade or profession gives: a chamber of any kind, the title, the rules. */
const PROFESSION_DETAILS = /kammer(?:n|zugehörigkeit)?(?!\p{L})|aufsichtsbehörde|gewerbeaufsicht|berufsbezeichnung|berufsrechtlich|handwerksordnung/iu;
const hasProfessionDetails = (text: string): boolean => PROFESSION_DETAILS.test(text);

/** The Telemediengesetz as a source of the imprint duty. It was repealed on 14 May 2024. */
const TMG = new RegExp(`Telemediengesetz|${NOT_A_LETTER}TMG${NOT_FOLLOWED_BY_LETTER}`, "u");

const tmgQuote = (text: string): string | undefined => quoteAround(text, TMG);

/** The name the TDDDG had until 14 May 2024. */
const TTDSG = new RegExp(`${NOT_A_LETTER}(?:TTDSG${NOT_FOLLOWED_BY_LETTER}|Telekommunikations?-Telemedien-Datenschutz-?gesetz)`, "giu");
const TDDDG = /TDDDG|Digitale-Dienste-Datenschutz/iu;

/** A quote with the old name of the TDDDG. A place that names the new one beside it explains the change and does not count. */
const ttdsgQuote = (text: string): string | undefined => {
    for (const match of text.matchAll(TTDSG)) {
        const around = surroundings(text, match);

        if (!TDDDG.test(around)) {
            return truncateQuote(around);
        }
    }

    return undefined;
};

// ---------------------------------------------------------------------------------------------------------------------
// Dispute resolution: VSBG § 36, and the closed EU platform
// ---------------------------------------------------------------------------------------------------------------------

/** The words of a consumer arbitration notice. "Online-Streitbeilegung" alone is the closed EU platform, not this. */
const DISPUTE = /verbraucherschlicht|verbraucherstreitbeilegung|schlichtungsstelle|streitbeilegungsverfahren|(?<!online[- ])streitbeilegung(?! ?plattform)/iu;

const NOT_WILLING_PATTERNS = [
    /beteilig(?:e|en|t)(?: \p{L}+){0,3} nicht|nicht(?: \p{L}+){0,3} beteilig/iu,
    /nicht (?:dazu )?(?:bereit|verpflichtet|teil)|weder (?:bereit|verpflichtet)|keine (?:teilnahme|bereitschaft)/iu,
    /nehmen? (?:wir |sie )?nicht[^.]{0,60}teil|nicht an[^.]{0,80}teil/iu,
    /not (?:willing|obliged|obligated)/iu,
];
const WILLING = /bereit|verpflichtet|nehmen[^.]{0,140}teil|teilnahme|willing|participate/iu;

type DisputeClass = "none" | "not-willing" | "unclear" | "willing";

interface DisputeNotice {
    /** True when the notice names a body with a web address and a postal code. Only asked of a willing notice. */
    hasBodyDetails: boolean;
    kind: DisputeClass;
    quote: string | undefined;
}

const DISPUTE_EVERY = new RegExp(DISPUTE.source, "giu");

const WINDOW = 320;
const BODY_AFTER = 700;
const QUOTE_BEFORE = 40;
const QUOTE_AFTER = 160;

const WEB_ADDRESS = /https?:\/\/|www\./i;
const FIVE_DIGITS = /\d{5}/;

const classify = (around: string): DisputeClass => {
    if (NOT_WILLING_PATTERNS.some((pattern) => pattern.test(around))) {
        return "not-willing";
    }

    return WILLING.test(around) ? "willing" : "unclear";
};

/** What the text says about consumer arbitration: nothing, willing, not willing, or something that is neither. */
const disputeNotice = (text: string): DisputeNotice => {
    const notices = [...text.matchAll(DISPUTE_EVERY)].map(({ index }) => {
        return { index, kind: classify(text.slice(Math.max(0, index - WINDOW), index + WINDOW)) };
    });
    // A heading in a table of contents says nothing yet: the first place that takes a position is the notice.
    const notice = notices.find(({ kind }) => kind !== "unclear") ?? notices[0];

    if (notice === undefined) {
        return { hasBodyDetails: false, kind: "none", quote: undefined };
    }

    // The name, the address and the website of the body can follow over several lines, after any of the mentions.
    const hasBodyDetails = notices.some(({ index }) => {
        const near = text.slice(Math.max(0, index - WINDOW), index + BODY_AFTER);

        return WEB_ADDRESS.test(near) && FIVE_DIGITS.test(near);
    });

    return { hasBodyDetails, kind: notice.kind, quote: truncateQuote(text.slice(Math.max(0, notice.index - QUOTE_BEFORE), notice.index + QUOTE_AFTER)) };
};

const ODR_LINK = /ec\.europa\.eu\/(?:consumers\/)?odr/i;
const hasOdrMention = (text: string, parsed: ParsedHtml): boolean => ODR_LINK.test(text) || parsed.anchors.some((anchor) => ODR_LINK.test(anchor.href));

// ---------------------------------------------------------------------------------------------------------------------
// Commercial communication: DDG § 6
// ---------------------------------------------------------------------------------------------------------------------

const EXTERNAL_HREF = /^https?:\/\//i;
const AFFILIATE_PARAMETER = /[?&](?:aff|aff_id|affid|affiliate|affiliate_id|partner_id|partnerid)=|utm_medium=affiliate/i;
const ADVERTISING_LABEL = ["anzeige", "werbung", "werbelink", "sponsored", "gesponsert", "affiliate", "partnerlink", "provision", "advertisement", "paid link"];

/** The first link to another site that carries an affiliate-style parameter, as a short quote. */
const affiliateLink = (parsed: ParsedHtml, site: string): string | undefined => {
    const anchor = parsed.anchors.find((entry) => AFFILIATE_PARAMETER.test(entry.href) && EXTERNAL_HREF.test(entry.href) && !entry.href.includes(site));

    return anchor ? truncateQuote(anchor.href) : undefined;
};

const hasAdvertisingLabel = (text: string): boolean => hasWord(text, ADVERTISING_LABEL);

/**
 * A prize draw that takes place. The plural and "Kunden zu gewinnen" are not one: an agency offers to run draws, a club wants to win members.
 */
const PRIZE_DRAW =
    /(?<!\p{L})(?:gewinnspiel(?!e(?!\p{L})|en(?!\p{L}))|verlosung(?!en)|preisausschreiben|jetzt gewinnen|(?:gibt es|gibt's|etwas|preise) zu gewinnen|zu gewinnen gibt)/giu;
const PARTICIPATION_CONDITIONS = ["teilnahmebedingung", "aktionsbedingung", "gewinnspielbedingung", "conditions of participation"];

/** A page that only links to a draw (a menu entry) is not the page of the draw: that one is judged itself. */
const hasPrizeDraw = (parsed: ParsedHtml): boolean => {
    const mentions = (text: string): number => text.match(PRIZE_DRAW)?.length ?? 0;
    const linked = parsed.anchors.reduce((sum, anchor) => sum + mentions(anchor.text), 0);

    return mentions(parsed.text) > linked;
};
const hasParticipationConditions = (text: string, parsed: ParsedHtml): boolean =>
    hasWord(text, PARTICIPATION_CONDITIONS) || parsed.anchors.some((anchor) => hasWord(`${anchor.text} ${anchor.href}`, PARTICIPATION_CONDITIONS));

// ---------------------------------------------------------------------------------------------------------------------
// Privacy policy: DSGVO Art. 13
// ---------------------------------------------------------------------------------------------------------------------

/** Art. 6 Abs. 1 DSGVO, or the acts of the churches, which have their own. */
const ART_6_ABS_1 = /DSG-EKD|(?<!\p{L})KDG(?!\p{L})|Art(?:ikel|\.)?\s*6\s*(?:Abs(?:atz|\.)?\s*)?\(?1\)?/iu;
const LIT_F = /(?:lit\.?|buchst(?:abe|\.)?|bst\.?)\s*f\b|\(1\)\s*f\b|\b1\s*f\b/iu;
const LEGITIMATE_INTEREST = /berechtigte[nsr]?\s+interesse/iu;
const THIRD_COUNTRY =
    /drittland|drittländer|drittstaat|\busa\b|vereinigte staaten|außerhalb (?:der eu|des ewr|des europäischen wirtschaftsraums)|standardvertragsklausel|standarddatenschutzklausel|data privacy framework|angemessenheitsbeschluss/iu;

const RIGHTS: ReadonlyArray<readonly [string, RegExp]> = [
    ["Auskunft", /auskunft/iu],
    ["Berichtigung", /berichtig/iu],
    ["Löschung", /lösch/iu],
    ["Einschränkung", /einschränk|einzuschränken/iu],
    ["Widerspruch", /widerspruch|widersprechen/iu],
    ["Datenübertragbarkeit", /datenübertrag|maschinenlesbar|übertragbarkeit|art(?:ikel|\.)?\s?20\s(?:abs\.?\s?\d\s)?(?:EU-?)?DS-?GVO/iu],
];

const SENTENCE_END = /(?<=[.!?])\s+/;
const VERANTWORTLICH = /verantwortlich/giu;
const POSTCODE_AND_CITY_AFTER = /\d{5}\s+\p{Lu}/gu;
/** An Austrian or Swiss postcode (four digits) and a city after the word controller. A run of digits that is part of a longer number is not one. */
const FOUR_DIGIT_POSTCODE_AND_CITY_AFTER = /(?<![\p{L}\p{N}])(?:A-|AT-|CH-)?\d{4}\s+\p{Lu}/gu;
const POSTCODES_AFTER = { at: FOUR_DIGIT_POSTCODE_AND_CITY_AFTER, ch: FOUR_DIGIT_POSTCODE_AND_CITY_AFTER, de: POSTCODE_AND_CITY_AFTER } as const;
const THIRD_COUNTRY_WORD = /drittland|drittländer|\busa\b|vereinigte staaten/iu;

const sentencesOf = (text: string): string[] => text.split(SENTENCE_END);

/** Abbreviations whose final dot does not end a sentence, such as `§ 18 Abs. 2`. */
const SENTENCE_ABBREVIATION = /(?<!\p{L})(?:Abs|Art|Nr|Ziff|Buchst|lit|S|z|b|d|h|bzw|ca|usw|ggf|inkl|exkl|Dr|Prof)\.$/iu;

const fullSentencesOf = (text: string): string[] => {
    const sentences: string[] = [];

    for (const sentence of sentencesOf(text)) {
        if (sentences.length > 0 && SENTENCE_ABBREVIATION.test(sentences.at(-1) ?? "")) {
            sentences[sentences.length - 1] = `${sentences.at(-1)} ${sentence}`;
        } else {
            sentences.push(sentence);
        }
    }

    return sentences;
};

/**
 * A quote around the first mention of an outdated name that is used as a current legal basis, not explained as history.
 * A sentence that names the successor or says the old name no longer applies is left out.
 */
const outdatedLawQuote = (text: string, name: RegExp, history: RegExp, basis: RegExp): string | undefined => {
    for (const sentence of fullSentencesOf(text)) {
        if (history.test(sentence) || !basis.test(sentence)) {
            continue;
        }

        const quote = quoteAround(sentence, name);

        if (quote !== undefined) {
            return quote;
        }
    }

    return undefined;
};

/** The EU-US Privacy Shield, invalidated by CJEU C-311/18 on 16 July 2020. */
const PRIVACY_SHIELD = /(?<!\p{L})(?:EU[-\s/–—]?US(?:A)?[-\s/–—]?)?(?:Privacy[-\s–—]?Shield|Datenschutzschild(?:es|s)?)(?!\p{L})/iu;
/** The successor, and the wording of a historical mention that says the old decision no longer applies. */
const PRIVACY_SHIELD_HISTORY =
    /data privacy framework|(?<!\p{L})DPF(?!\p{L})|datenschutzrahmen|2023\/1795|schrems|c-311\/18|für ungültig|ungültig erklärt|nicht mehr (?:gültig|anerkannt|verwendet|genutzt)|außer kraft|aufgehoben|abgelöst|ersetzt|ausgelaufen|veraltet|ehemalig|früher|bis (?:zum )?(?:16\.\s?)?(?:juli )?2020|invalidat|no longer|replaced|formerly|until 2020/iu;
/** A transfer to the US or the legal basis for one, so a name used for something else is not reported. */
const PRIVACY_SHIELD_BASIS =
    /übermittl|transfer|drittland|drittstaat|\busa\b|vereinigte staaten|angemessenheitsbeschluss|rechtsgrundlage|zertifizier|gemäß|auf grundlage|gestützt|stütz|anerkannt|adequacy|certif|rely|relies|based on/iu;

const privacyShieldQuote = (text: string): string | undefined => outdatedLawQuote(text, PRIVACY_SHIELD, PRIVACY_SHIELD_HISTORY, PRIVACY_SHIELD_BASIS);

/** The Rundfunkstaatsvertrag, repealed by Art. 2 of the MStV in force from 7 November 2020. */
const RSTV = /(?<!\p{L})(?:RStV|rundfunkstaatsvertrag(?:es|s)?(?!\p{L}))/iu;
/** The new name, and the wording of a historical mention that says the old treaty no longer applies. */
const RSTV_HISTORY =
    /(?<!\p{L})MStV(?!\p{L})|medienstaatsvertrag|abgelöst|ersetzt|aufgehoben|außer kraft|nicht mehr|ehemalig|früher|bis (?:zum )?(?:7\.\s?)?(?:november )?2020|repealed|replaced|former/iu;
/** A reference to a paragraph or another legal basis in an imprint. */
const IMPRINT_LAW_BASIS =
    /§\s?\d+|gemäß|nach|laut|auf grundlage|aufgrund|im sinne|verantwortlich|angaben|impressum|kennzeichnung|rechtlich|pursuant|according to|under|based on/iu;

const rstvQuote = (text: string): string | undefined => outdatedLawQuote(text, RSTV, RSTV_HISTORY, IMPRINT_LAW_BASIS);

/** The Teledienstegesetz and the Mediendienste-Staatsvertrag, both repealed on 1 March 2007. The letters TDG alone can be a name, so they need a reference in front. */
const TDG_MDSTV =
    /(?<!\p{L})(?:[Tt]eledienste-?[Gg]esetz(?:es)?|[Mm]ediendienste-?\s?[Ss]taatsvertrag(?:e?s)?|MDStV|(?:§[^§]{1,30}?|(?:[Gg]emäß|[Nn]ach|[Gg]em\.|[Ll]aut)\s(?:dem\s)?)(?<!\p{L})TDG)(?!\p{L})/u;
const TDG_MDSTV_HISTORY =
    /(?<!\p{L})(?:DDG|MStV)(?!\p{L})|digitale-dienste-gesetz|medienstaatsvertrag|abgelöst|ersetzt|aufgehoben|außer kraft|nicht mehr|ehemalig|früher|vormals|bis (?:zum )?(?:(?:1|28)\.\s?)?(?:märz |februar )?2007|repealed|replaced|former/iu;

const tdgMdstvQuote = (text: string): string | undefined => outdatedLawQuote(text, TDG_MDSTV, TDG_MDSTV_HISTORY, IMPRINT_LAW_BASIS);

/** What a template leaves for the owner to fill in. Only wordings that no finished text has; a plain "Musterstadt" or a bracket is not enough. */
const TEMPLATE_TEXT: ReadonlyArray<RegExp> = [
    /[[{][^[\]{}]{0,120}(?<!\p{L}|zum )(?:einfügen|einzufügen|eintragen|einzutragen|einsetzen|einzusetzen|platzhalter)(?!\p{L})[^[\]{}]{0,120}[\]}]/giu,
    /[[{]\s?hier\s[^[\]{}]{0,120}(?<!\p{L})(?:eingeben|angeben|ergänzen)(?!\p{L})[^[\]{}]{0,120}[\]}]/giu,
    /[[{]\s?(?:(?:ihre?|deine?|euer|eure)\s(?:name|firma|firmenname|anschrift|adresse|telefonnummer|e-?mail-?adresse)|firmenname|unternehmensname|name des (?:unternehmens|verantwortlichen|anbieters|hosters)|straße(?: und|,)? hausnummer|plz(?: und|,)? ort)\s?[\]}]/giu,
    /(?<!\p{L})(?:(?:max|erika) mustermann|musterfirma|musterstr(?:aße|\.)\s?\d|12345 musterstadt|\d{5} musterhausen)(?!\p{L})/giu,
    /@muster(?:firma|mann|domain)\.\p{L}{2,}/giu,
];
/** An example for whoever fills in a form is not a detail of the provider. */
const EXAMPLE_BEFORE = /(?:z\.\s?b\.|beispiel\p{L}*|etwa|e\.g\.)[\s:„"(]{0,4}$/iu;

/** A quote around the first piece of a template that was never filled in. */
const templateQuote = (text: string): string | undefined => {
    for (const pattern of TEMPLATE_TEXT) {
        for (const match of text.matchAll(pattern)) {
            if (!EXAMPLE_BEFORE.test(text.slice(Math.max(0, match.index - 25), match.index))) {
                return truncateQuote(surroundings(text, match));
            }
        }
    }

    return undefined;
};

/** The Art. 13 items a policy text names, as the notes of the research list them, with the text search that finds each. */
interface PrivacyItem {
    /** True when the text names the item; `postcode` is the postcode shape of the site's area. */
    present: (text: string, postcode: "at" | "ch" | "de") => boolean;
    /** The place in Art. 13 DSGVO: `(1) a` is Abs. 1 Buchstabe a. */
    ref: string;
}

/** True when an address or an e-mail address follows the word controller closely. The postcode is German (five digits) unless `postcode` says Austrian or Swiss (four). */
const hasController = (text: string, postcode: "at" | "ch" | "de" = "de"): boolean => {
    for (const match of text.matchAll(VERANTWORTLICH)) {
        const after = text.slice(match.index, match.index + 600);
        const hasPostcode = [...after.matchAll(POSTCODES_AFTER[postcode])].some((found) => !isCopyrightYear(after, found.index));

        if (hasPostcode || (postcode === "de" && foreignAddressAt(after) !== undefined) || showsEmail(after) || after.includes("@")) {
            return true;
        }
    }

    // Some policies name the body under another heading ("Kontaktdaten der Stadt …"): without the word, a street with a city and an e-mail address will do.
    return !text.toLowerCase().includes("verantwortlich") && firstAddressAt(text) !== undefined && showsEmail(text);
};

/** The credit of a text generator names its author as an officer: "tätig als externer Datenschutzbeauftragter in …". */
const OFFICER_CREDIT = /(?<!\p{L})extern\p{L}{0,3} datenschutzbeauftragte[^.]{0,60}tätig|tätig[^.]{0,60}(?<!\p{L})extern\p{L}{0,3} datenschutzbeauftragte/giu;
const hasDataProtectionOfficer = (text: string): boolean => hasWord(text.replaceAll(OFFICER_CREDIT, " "), ["datenschutzbeauftragt"]);
const hasLegalBasis = (text: string): boolean => ART_6_ABS_1.test(text);
/** True when the policy relies on Art. 6 Abs. 1 lit. f; only then Art. 13 Abs. 1 d asks for the legitimate interests. */
const hasLegitimateInterestClaim = (text: string): boolean => ART_6_ABS_1.test(text) && LIT_F.test(text);
const hasLegitimateInterestText = (text: string): boolean => LEGITIMATE_INTEREST.test(text);
const hasRecipients = (text: string): boolean =>
    hasWord(text, ["empfänger", "auftragsverarbeit", "dienstleister", "hosting", "weitergabe", "weitergegeben", "übermittelt an"]);
const hasThirdCountryMention = (text: string): boolean => THIRD_COUNTRY.test(text);

/** The words a Swiss privacy notice uses for the same things: the Swiss act speaks of Bearbeitung and Bekanntgabe, not Verarbeitung and Übermittlung. */
const SWISS_RECIPIENT_WORDS = ["auftragsbearbeit", "bekanntgabe", "bekanntgegeben", "bekannt gegeben"];
const hasRecipientsCh = (text: string): boolean => hasRecipients(text) || hasWord(text, SWISS_RECIPIENT_WORDS);

/** The stem of the word purpose, and the verbs that name what a processing is for. */
const PURPOSE_WORDS = ["zweck", "dient", "dienen"];
const hasPurpose = (text: string): boolean => hasWord(text, PURPOSE_WORDS);

/** A mention of a state outside Switzerland, or of "abroad" in either spelling of the Swiss ß. */
const ABROAD =
    /ausland|ausserhalb der schweiz|außerhalb der schweiz|drittstaat|drittland|drittländer|\busa\b|vereinigte staaten|europäische union|\beu\b|\bewr\b/iu;
const hasAbroadMention = (text: string): boolean => ABROAD.test(text);

/** What one may ask ("Auskunft, ob Daten in ein Drittland übermittelt werden"), and a transfer that does not take place: neither names a transfer. */
const NO_TRANSFER = /auskunft|unterrichtet|verlangen|kein|nicht (?:an|in|statt|übermittelt|übertragen|weitergegeben)/iu;
/** A mechanism of Art. 44 to 49 that the text names, for whichever transfer. The Privacy Shield is none since July 2020. */
const TRANSFER_MECHANISM =
    /standard(?:vertrags|datenschutz|schutz)klausel|data privacy framework|(?<!\p{L})DPF(?!\p{L})|angemessenheitsbeschluss|geeignete[nr]? garantie|binding corporate|art(?:ikel|\.)?\s?4[5-9](?!\d)/iu;

/** The right of access includes the safeguards of Art. 46: the list of rights names them without saying that there are any. */
const RIGHT_TO_SAFEGUARDS = /(?:auskunft|recht|verlangen|unterrichtet).{0,200}?garantien.{0,120}?(?:übermittlung|unterrichtet)/giu;

/** A quote of the first sentence that names a third country, when the text names no safeguard for a transfer anywhere. */
const transferWithoutSafeguard = (text: string): string | undefined => {
    const sentence = sentencesOf(text).find((entry) => THIRD_COUNTRY_WORD.test(entry) && !NO_TRANSFER.test(entry));

    return sentence === undefined || TRANSFER_MECHANISM.test(text.replaceAll(RIGHT_TO_SAFEGUARDS, " ")) ? undefined : quoteAround(sentence, THIRD_COUNTRY_WORD);
};

const RETENTION_PATTERNS = [
    /(?:nach|innerhalb von|binnen)[^.]{0,40}(?:tage|woche|monate?|jahre?)n?(?!\p{L})[^.]{0,60}gelöscht/iu,
    /(?:wir|werden|wird)[^.]{0,60}(?:löschen|gelöscht)[^.]{0,80}(?:sobald|wenn|spätestens|nach)(?!\p{L})/iu,
    /(?:zwei|drei|vier|sechs|sieben|acht|zehn|zwölf|vierzehn) (?:tage|wochen|monate|jahre)/iu,
    /speicherdauer|speicherfrist|aufbewahrungs(?:frist|dauer)|dauer der (?:daten)?(?:speicherung|aufbewahrung)|löschfrist|löschung nach/iu,
    /gespeichert (?:bis|für|solange)|gelöscht (?:nach|sobald|wenn)/iu,
    /\d{1,4} ?(?:tage|monate|jahre)/iu,
];

const hasRetention = (text: string): boolean => RETENTION_PATTERNS.some((pattern) => pattern.test(text));

const missingRights = (text: string): string[] => RIGHTS.filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
const CONSENT_WORD = /einwilligung/iu;
const WITHDRAWAL_WORD = /widerruf/iu;
const COMPLAINT_WORD = /beschwerde|beschweren/iu;
/** The authority by its kind, by the name of the Austrian one or by the title of its head. */
const AUTHORITY_WORD = /aufsichtsbehörde|datenschutzbehörde|(?:landes|bundes)beauftragte/iu;
const COMPLAINT_ARTICLE = /beschwerde[^.]{0,60}art(?:ikel|\.)?\s?77/iu;
/** Whether someone must give their data, and what happens if not. "Zur Bereitstellung der Website erforderlich" and "gesetzlich vorgeschriebene Fristen" are about something else. */
const REQUIRED_PATTERNS = [
    /gesetzlich (?:oder|noch|und) vertraglich(?!\p{L})|vertraglich (?:oder|noch|und) gesetzlich(?!\p{L})/iu,
    /nicht bereit(?:ge|zu)?stell|nichtbereitstellung|pflicht(?:angabe|feld)/iu,
    /(?:bereitstellung (?:(?:ihrer|deiner|der|dieser|von|personenbezogene[nr]) ){0,3}(?:\p{L}+-)?(?:daten|angaben|informationen)|angabe|mitteilung)n?(?!\p{L})[^.]{0,90}(?:vorgeschrieben|verpflichtet|freiwillig|erforderlich)/iu,
    /(?:verpflichtet|keine pflicht)[^.]{0,90}(?:bereitzustellen|anzugeben|mitzuteilen|bereitstell)/iu,
    /ohne (?:sie|diese|deren|die|ihre)[^.]{0,60}(?:nicht|kein)[^.]{0,60}(?:bearbeit|beantwort|versend|schließ|erbring|möglich)/iu,
];
const AUTOMATED_DECISION = /automatisierte[nr]? (?:entscheidung|einzel)/iu;
const PROFILING = /profiling/iu;
/** The sentences on the right to object name profiling too and say nothing about whether it takes place. */
const OBJECTION = /widerspr|direktwerb|gestützt/iu;

/** "Dafür ist keine Einwilligung nötig" is no processing that rests on consent. */
const hasConsentMention = (text: string): boolean => CONSENT_WORD.test(text.replaceAll(/keine(?:r|rlei)? einwilligung/giu, ""));
const hasWithdrawalMention = (text: string): boolean => WITHDRAWAL_WORD.test(text);
const hasComplaintRight = (text: string): boolean => COMPLAINT_ARTICLE.test(text) || (COMPLAINT_WORD.test(text) && AUTHORITY_WORD.test(text));
const hasRequiredNote = (text: string): boolean => REQUIRED_PATTERNS.some((pattern) => pattern.test(text));
/** The right of access lists "das Bestehen einer automatisierten Entscheidungsfindung": what one may ask, not what the site does. */
const ACCESS_LIST = /bestehen einer automatisierten[^.]{0,160}/giu;

const hasAutomatedDecisionNote = (text: string): boolean =>
    AUTOMATED_DECISION.test(text.replaceAll(ACCESS_LIST, " ")) ||
    sentencesOf(text.replaceAll(ACCESS_LIST, " ")).some((sentence) => PROFILING.test(sentence) && !OBJECTION.test(sentence));

const DOUBLE_OPT_IN = /double[\s-]?opt[\s-]?in|bestätigungs-?(?:link|e-?mail|mail)/iu;
const hasDoubleOptInNote = (text: string): boolean => DOUBLE_OPT_IN.test(text);

/** A short quote around the first mention of a third country, for a finding. */
const PRIVACY_ITEMS: ReadonlyArray<PrivacyItem> = [
    { present: hasController, ref: "(1) a" },
    { present: hasDataProtectionOfficer, ref: "(1) b" },
    { present: hasLegalBasis, ref: "(1) c" },
    { present: (text) => hasLegitimateInterestClaim(text) && hasLegitimateInterestText(text), ref: "(1) d" },
    { present: hasRecipients, ref: "(1) e" },
    { present: hasThirdCountryMention, ref: "(1) f" },
    { present: hasRetention, ref: "(2) a" },
    { present: (text) => missingRights(text).length === 0, ref: "(2) b" },
    { present: (text) => hasConsentMention(text) && hasWithdrawalMention(text), ref: "(2) c" },
    { present: hasComplaintRight, ref: "(2) d" },
    { present: hasRequiredNote, ref: "(2) e" },
    { present: hasAutomatedDecisionNote, ref: "(2) f" },
];

/** The places in Art. 13 DSGVO whose items the text names, joined for a message: `(1) a, (1) c`. */
const privacyItemsFound = (text: string, postcode: "at" | "ch" | "de" = "de"): string =>
    PRIVACY_ITEMS.filter((item) => item.present(text, postcode))
        .map((item) => item.ref)
        .join(", ");

export type { DisputeClass, DisputeNotice, LegalForm };
export {
    affiliateLink,
    disputeNotice,
    followUpWordsIn,
    hasAbroadMention,
    hasAdvertisingLabel,
    hasAutomatedDecisionNote,
    hasComplaintRight,
    hasConsentMention,
    hasContactForm,
    hasController,
    hasDataProtectionOfficer,
    hasDoubleOptInNote,
    hasEmail,
    hasLegalBasis,
    hasLegitimateInterestClaim,
    hasLegitimateInterestText,
    hasOdrMention,
    hasParticipationConditions,
    hasPhone,
    hasPostalAddress,
    hasPrizeDraw,
    hasProfessionDetails,
    hasPurpose,
    hasRecipients,
    hasRecipientsCh,
    hasRegisterNumber,
    hasRepresentative,
    hasRequiredNote,
    hasRetention,
    hasTaxId,
    hasThirdCountryMention,
    hasWithdrawalMention,
    hasWord,
    isSmallBusiness,
    legalFormsIn,
    missingRights,
    ownText,
    privacyItemsFound,
    privacyShieldQuote,
    rstvQuote,
    sectorWordsIn,
    tdgMdstvQuote,
    templateQuote,
    tmgQuote,
    transferWithoutSafeguard,
    ttdsgQuote,
    vatIdMalformed,
    vatIdPlaceholder,
};
