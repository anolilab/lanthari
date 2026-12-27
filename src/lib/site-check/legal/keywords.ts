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

/** The legal forms the text names. */
const legalFormsIn = (text: string): LegalForm[] => LEGAL_FORMS.filter((form) => form.pattern.test(text));

/** A postcode and a city. A run of digits that is part of a longer number (a VAT id, a register number) is not one. */
const POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:D-|DE-)?\d{5}\s+\p{Lu}\p{L}+/gu;
/** The same with an Austrian postcode, which has four digits. */
const AUSTRIAN_POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:A-|AT-)?\d{4}\s+\p{Lu}\p{L}+/gu;
/** A house number (or a range, or a letter) with up to three more parts (staircase, door: `12/3/5`, `12-14/3/5`) and a separator, at the end of the text before a postcode. */
const HOUSE_NUMBER_AT_END = /\s\d{1,4}\s?[a-z]?(?:\s?[-–/]\s?\d{1,4}[a-z]?){0,3}\s?[,·|–-]?\s?$/u;
const STREET_WORD_AT_END = /\p{L}[\p{L}.-]{1,40}$/u;
/** The longest stretch before a postcode that is searched for a street. A bounded window keeps the search linear in the text. */
const STREET_WINDOW = 120;

/** A year, or a range of years, after a copyright sign: "© 2025 Muster GmbH" has the shape of a four-digit postcode and a city. */
const COPYRIGHT_BEFORE = /(?:©|\(c\)|copyright)\s*(?:\d{4}\s*[-–]\s*)?$/iu;

const isCopyrightYear = (text: string, index: number): boolean => COPYRIGHT_BEFORE.test(text.slice(Math.max(0, index - 24), index));

const isStreetBefore = (text: string, postcodeAt: number): boolean => {
    const window = text.slice(Math.max(0, postcodeAt - STREET_WINDOW), postcodeAt);
    const number = HOUSE_NUMBER_AT_END.exec(window);

    return number !== null && STREET_WORD_AT_END.test(window.slice(0, number.index));
};

/** The same with a Swiss postcode, which has four digits too. */
const SWISS_POSTCODE_AND_CITY = /(?<![\p{L}\p{N}])(?:CH-)?\d{4}\s+\p{Lu}\p{L}+/gu;

const POSTCODES = { at: AUSTRIAN_POSTCODE_AND_CITY, ch: SWISS_POSTCODE_AND_CITY, de: POSTCODE_AND_CITY } as const;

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

    return parsed.hasAddressElement && hasPostcode;
};

const OBFUSCATED_EMAIL = /[\w.+-]{1,64}\s?(?:\[at\]|\(at\)|\[ät\]|\(ät\)|\{at\})\s?[\w.-]{1,64}\.\p{L}{2,}/iu;

/** A host that hides addresses from crawlers leaves this text and a link to its own decoding path behind. */
const HIDDEN_EMAIL = "[email protected]";
const HIDDEN_EMAIL_PATH = "/cdn-cgi/l/email-protection";

const hasEmail = (text: string, parsed: ParsedHtml): boolean =>
    emailsIn(text).length > 0 ||
    linkedContacts(parsed, "mailto:").length > 0 ||
    OBFUSCATED_EMAIL.test(text) ||
    text.includes(HIDDEN_EMAIL) ||
    parsed.anchors.some((anchor) => anchor.href.includes(HIDDEN_EMAIL_PATH));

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

const REGISTER_ABBREVIATION = /\b(?:HRA|HRB|GnR|PR|VR)\s?(?:Nr\.?\s?)?\d{1,7}\b/;
const REGISTER_WORD = /(?:handels)?registernummer\s?:?\s?\d{1,12}/i;

const hasRegisterNumber = (text: string): boolean => REGISTER_ABBREVIATION.test(text) || REGISTER_WORD.test(text);

const REPRESENTATIVE_WORDS = [
    "geschäftsführ",
    "vorstand",
    "inhaber",
    "vertreten durch",
    "vertretungsberechtigt",
    "gesetzlicher vertreter",
    "gesetzliche vertreter",
    "represented by",
    "managing director",
];

const hasRepresentative = (text: string): boolean => hasWord(text, REPRESENTATIVE_WORDS);

const VAT_ID = /(?<![\p{L}\p{N}])DE\s?\d{3}\s?\d{3}\s?\d{3}(?!\d)/gu;
const W_ID_LABEL = /wirtschafts-?identifikationsnummer|W-?IdNr/i;

/** `DE` and nine digits or the letter X, in any grouping. An IBAN and a packaging register number are longer and do not match. */
const VAT_ID_SHAPE = /(?<![\p{L}\p{N}])DE[\s-]?(?:[\dXx][\s.]?){8}[\dXx](?![\p{L}\p{N}])/gu;
/** One character nine times, or the digits in order. None of these numbers has a valid check digit, so none belongs to a company. */
const PLACEHOLDER_DIGITS = /^(?:([\dX])\1{8}|012345678|123456789|987654321)$/iu;

const isPlaceholder = (vatId: string): boolean => PLACEHOLDER_DIGITS.test(vatId.slice(2).replaceAll(/[\s.-]/gu, ""));

/** A number from a template that stands where the VAT id belongs, as it is written there. */
const vatIdPlaceholder = (text: string): string | undefined => (text.match(VAT_ID_SHAPE) ?? []).find((vatId) => isPlaceholder(vatId));

/** A VAT id (`DE` and nine digits, no placeholder) or a mention of the business identification number. */
const hasTaxId = (text: string): boolean => (text.match(VAT_ID) ?? []).some((vatId) => !isPlaceholder(vatId)) || W_ID_LABEL.test(text);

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

const sectorWordsIn = (text: string): string[] => wordsFound(text, SECTOR_WORDS);
const followUpWordsIn = (text: string): string[] => wordsFound(text, FOLLOW_UP_WORDS);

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
    /nicht (?:bereit|verpflichtet|teil)|weder (?:bereit|verpflichtet)|keine (?:teilnahme|bereitschaft)/iu,
    /nehmen? (?:wir |sie )?nicht[^.]{0,60}teil|nicht an[^.]{0,80}teil/iu,
    /not (?:willing|obliged|obligated)/iu,
];
const WILLING = /bereit|verpflichtet|nehmen[^.]{0,60}teil|teilnahme|willing|participate/iu;

type DisputeClass = "none" | "not-willing" | "unclear" | "willing";

interface DisputeNotice {
    /** True when the notice names a body with a web address and a postal code. Only asked of a willing notice. */
    hasBodyDetails: boolean;
    kind: DisputeClass;
    quote: string | undefined;
}

const WINDOW = 320;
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
    const match = DISPUTE.exec(text);

    if (!match) {
        return { hasBodyDetails: false, kind: "none", quote: undefined };
    }

    const around = text.slice(Math.max(0, match.index - WINDOW), match.index + WINDOW);

    return {
        hasBodyDetails: WEB_ADDRESS.test(around) && FIVE_DIGITS.test(around),
        kind: classify(around),
        quote: truncateQuote(text.slice(Math.max(0, match.index - QUOTE_BEFORE), match.index + QUOTE_AFTER)),
    };
};

const ODR_LINK = /ec\.europa\.eu\/consumers\/odr/i;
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

const PRIZE_DRAW = ["gewinnspiel", "verlosung", "preisausschreiben", "jetzt gewinnen", "zu gewinnen"];
const PARTICIPATION_CONDITIONS = ["teilnahmebedingung", "aktionsbedingung", "gewinnspielbedingung", "conditions of participation"];

const hasPrizeDraw = (text: string): boolean => hasWord(text, PRIZE_DRAW);
const hasParticipationConditions = (text: string, parsed: ParsedHtml): boolean =>
    hasWord(text, PARTICIPATION_CONDITIONS) || parsed.anchors.some((anchor) => hasWord(`${anchor.text} ${anchor.href}`, PARTICIPATION_CONDITIONS));

// ---------------------------------------------------------------------------------------------------------------------
// Privacy policy: DSGVO Art. 13
// ---------------------------------------------------------------------------------------------------------------------

const ART_6_ABS_1 = /Art(?:ikel|\.)?\s*6\s*(?:Abs(?:atz|\.)?\s*)?\(?1\)?/iu;
const LIT_F = /(?:lit\.?|buchstabe|bst\.?)\s*f\b|\(1\)\s*f\b|\b1\s*f\b/iu;
const LEGITIMATE_INTEREST = /berechtigte[nsr]?\s+interesse/iu;
const THIRD_COUNTRY =
    /drittland|drittländer|drittstaat|\busa\b|vereinigte staaten|außerhalb (?:der eu|des ewr|des europäischen wirtschaftsraums)|standardvertragsklausel|standarddatenschutzklausel|data privacy framework|angemessenheitsbeschluss/iu;
const SAFEGUARD = /standardvertragsklausel|standarddatenschutzklausel|data privacy framework|angemessenheitsbeschluss/iu;
const HEDGE =
    /möglicherweise|eventuell|unter umständen|in betracht|ggf\.|gegebenenfalls|nicht ausgeschlossen|(?:kann|können)[^.]{0,80}(?:übermittelt|übertragen|weitergegeben)/iu;

const RIGHTS: ReadonlyArray<readonly [string, RegExp]> = [
    ["Auskunft", /auskunft/iu],
    ["Berichtigung", /berichtigung/iu],
    ["Löschung", /löschung|löschen/iu],
    ["Einschränkung", /einschränkung/iu],
    ["Widerspruch", /widerspruch/iu],
    ["Datenübertragbarkeit", /datenübertrag|übertragbarkeit/iu],
];

const SENTENCE_END = /(?<=[.!?])\s+/;
const VERANTWORTLICH = /verantwortlich/giu;
const POSTCODE_AND_CITY_AFTER = /\d{5}\s+\p{Lu}/gu;
/** An Austrian or Swiss postcode (four digits) and a city after the word controller. A run of digits that is part of a longer number is not one. */
const FOUR_DIGIT_POSTCODE_AND_CITY_AFTER = /(?<![\p{L}\p{N}])(?:A-|AT-|CH-)?\d{4}\s+\p{Lu}/gu;
const POSTCODES_AFTER = { at: FOUR_DIGIT_POSTCODE_AND_CITY_AFTER, ch: FOUR_DIGIT_POSTCODE_AND_CITY_AFTER, de: POSTCODE_AND_CITY_AFTER } as const;
const THIRD_COUNTRY_WORD = /drittland|drittländer|\busa\b|vereinigte staaten/iu;

const sentencesOf = (text: string): string[] => text.split(SENTENCE_END);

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

        if (hasPostcode || emailsIn(after).length > 0 || after.includes("@")) {
            return true;
        }
    }

    return false;
};

const hasDataProtectionOfficer = (text: string): boolean => hasWord(text, ["datenschutzbeauftragt"]);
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

/** True when every sentence that names a third country is hedged and no sentence names a safeguard. */
const isThirdCountryHedged = (text: string): boolean => {
    const sentences = sentencesOf(text).filter((sentence) => THIRD_COUNTRY.test(sentence));

    return sentences.length > 0 && sentences.every((sentence) => !SAFEGUARD.test(sentence)) && sentences.some((sentence) => HEDGE.test(sentence));
};

const RETENTION_PATTERNS = [
    /speicherdauer|speicherfrist|aufbewahrungsfrist|löschung nach/iu,
    /gespeichert (?:bis|für|solange)|gelöscht (?:nach|sobald|wenn)/iu,
    /\d{1,4} ?(?:tage|monate|jahre)/iu,
];

const hasRetention = (text: string): boolean => RETENTION_PATTERNS.some((pattern) => pattern.test(text));

const missingRights = (text: string): string[] => RIGHTS.filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
const CONSENT_WORD = /einwilligung/iu;
const WITHDRAWAL_WORD = /widerruf/iu;
const COMPLAINT_WORD = /beschwerde/iu;
const AUTHORITY_WORD = /aufsichtsbehörde/iu;
const REQUIRED_PATTERNS = [
    /gesetzlich(?:e|en)? oder vertraglich|vertraglich oder gesetzlich|vorgeschrieben/iu,
    /nicht bereitstellen|bereitstellung[^.]{0,40}(?:erforderlich|verpflichtet)|keine pflicht/iu,
];
const AUTOMATED_DECISION = /automatisierte[nr]? entscheidung|profiling/iu;

const hasConsentMention = (text: string): boolean => CONSENT_WORD.test(text);
const hasWithdrawalMention = (text: string): boolean => WITHDRAWAL_WORD.test(text);
const hasComplaintRight = (text: string): boolean => COMPLAINT_WORD.test(text) && AUTHORITY_WORD.test(text);
const hasRequiredNote = (text: string): boolean => REQUIRED_PATTERNS.some((pattern) => pattern.test(text));
const hasAutomatedDecisionNote = (text: string): boolean => AUTOMATED_DECISION.test(text);

/** A short quote around the first mention of a third country, for a finding. */
const thirdCountryQuote = (text: string): string | undefined => quoteAround(text, THIRD_COUNTRY_WORD);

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
    hasEmail,
    hasLegalBasis,
    hasLegitimateInterestClaim,
    hasLegitimateInterestText,
    hasOdrMention,
    hasParticipationConditions,
    hasPhone,
    hasPostalAddress,
    hasPrizeDraw,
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
    isThirdCountryHedged,
    legalFormsIn,
    missingRights,
    privacyItemsFound,
    sectorWordsIn,
    thirdCountryQuote,
    tmgQuote,
    ttdsgQuote,
    vatIdPlaceholder,
};
