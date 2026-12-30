/**
 * The mask the free check's report goes through before it is stored (`public_checks.save`). The snippets of a report are up to 300 characters of the checked
 * page's markup, and an imprint or a contact block can put someone's e-mail address or phone number into one. The report needs the finding, the page and the
 * selector, not the person, so these two kinds of value are replaced by a placeholder:
 *
 * - an e-mail address (`name@example.de`, and the value of a `mailto:` link) becomes `[E-Mail-Adresse entfernt]`;
 * - a phone number (the value of a `tel:` link, and a run of 7 to 15 digits that has a separator or a leading `+`) becomes `[Nummer entfernt]`.
 *
 * Only these two are looked for. A name, a postal address, an address written out ("name at example dot de", `&#64;`), a number written in words and a
 * number without any separator are NOT detected: a pattern cannot tell a person's name from a company's or a street from a product, and the placeholder
 * must not eat the finding. The privacy text says exactly this much and no more.
 *
 * The mask walks the parsed report and changes string values only; keys, numbers and the structure stay. Every text is searched for e-mail addresses (a `mailto:`
 * or `tel:` value is recognised by its prefix). Phone numbers are looked for only where the report quotes the page: the `snippet` of a place and the `values` a
 * message is filled with (`PHONE_KEYS`); the engine's own texts (the observation, the recommendation, the legal basis, the fix) hold dates, article numbers
 * (`Verordnung (EU) 2016/679`) and ids that look like a number, and the page address and selector hold ids in a path. Paid and service reports do not pass through here.
 */

export const EMAIL_PLACEHOLDER = "[E-Mail-Adresse entfernt]";
export const NUMBER_PLACEHOLDER = "[Nummer entfernt]";

const MAILTO = /mailto:(?!\[E-Mail)[^\s"'<>]*/gi;
// An address: a local part, an `@`, a dotted host that ends in a word of letters (`.de`, `.com`), so `Inter:wght@400;700` and `bootstrap@5.3.0/dist` are not one. Every quantifier is
// bounded (a local part is at most 64 characters, a label 63), so a long run of letters with no `@` costs a few steps per character, not a rescan of the rest of the text.
const EMAIL = /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){0,7}\.\p{L}{2,24}(?![\p{L}\p{N}-])/gu;
// A snippet is cut at 300 characters (the engine ends a cut quote with `…`), so an address may end short: `max@praxis-be`. That is masked at the end of a text only.
const EMAIL_CUT = /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}.-]{0,253}…?$/u;
// A tel value may hold spaces (`tel:+49 711 1234567`), so digits and separators are taken up to the last digit.
const TEL = /tel:(?!\[Nummer)(?:[+\d()./\u00A0 -]{0,40}[\d)]|[^\s"'<>]*)/gi;
// Starts at a digit or `+` that does not continue a word, a path (`/`, `-`, `.`) or an address; ends at a digit.
const PHONE = /(?<![\w./@+-])\+?\d[\d ()./\u00A0-]{5,30}\d(?![\w-])/g;

// A date (`2026-12-01`, `01.12.2026`, with or without a time) and the number of an act of the Union (`2016/679`) are not phone numbers.
const DATE = /\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{2,4}|\b(?:19|20)\d{2}\/\d{1,4}\b/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const isPhone = (candidate: string): boolean => {
    const digits = candidate.replaceAll(/\D/g, "").length;

    return digits >= 7 && digits <= 15 && (candidate.startsWith("+") || /\D/.test(candidate)) && !DATE.test(candidate) && !IPV4.test(candidate);
};

/** Keys whose subtree quotes the checked page: the only places searched for phone numbers. */
const PHONE_KEYS = new Set(["snippet", "values"]);

const maskText = (text: string, phones: boolean): string => {
    const withoutMail = text.replaceAll(MAILTO, `mailto:${EMAIL_PLACEHOLDER}`).replaceAll(EMAIL, EMAIL_PLACEHOLDER).replace(EMAIL_CUT, EMAIL_PLACEHOLDER);
    const withoutTel = withoutMail.replaceAll(TEL, `tel:${NUMBER_PLACEHOLDER}`);

    return phones ? withoutTel.replaceAll(PHONE, (candidate) => (isPhone(candidate) ? NUMBER_PLACEHOLDER : candidate)) : withoutTel;
};

const walk = (value: unknown, phones: boolean): unknown => {
    if (typeof value === "string") {
        return maskText(value, phones);
    }

    if (Array.isArray(value)) {
        return value.map((entry) => walk(entry, phones));
    }

    if (typeof value === "object" && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, walk(entry, phones || PHONE_KEYS.has(key))]));
    }

    return value;
};

/** The report with every e-mail address and phone number in its texts replaced. Idempotent. */
export const maskFreeReport = (report: unknown): unknown => walk(report, false);

/** The same for a report as JSON text; a text that is not JSON is masked as one string, never stored unmasked. */
export const maskFreeReportJson = (json: string): string => {
    try {
        return JSON.stringify(maskFreeReport(JSON.parse(json)));
    } catch {
        return maskText(json, true);
    }
};
