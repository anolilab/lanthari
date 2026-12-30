import type { Locale } from "@/lib/site-check/types";

/**
 * The sentence every text-based legal rule carries in its recommendation, and the notice the report shows above the
 * results of the group `legal-pages`. The checks look for words and shapes in the page text. They do not read the text
 * the way a lawyer does, and a result says what a search found, never what the law requires of this site.
 */

const KEYWORD_CHECK_SENTENCE: Record<Locale, string> = {
    de: "Das ist eine Schlagwortsuche und keine Rechtsprüfung.",
    en: "This is a keyword search, not a legal review.",
};

/** The sentence that closes the recommendation of a rule whose reading of the law is left to a person who may judge it. */
const LEGAL_REVIEW_SENTENCE: Record<Locale, string> = {
    de: "Die rechtliche Einordnung bleibt einer fachkundigen Prüfung vorbehalten.",
    en: "The legal assessment is for a qualified review.",
};

/**
 * The sentence of `legal-odr-link` that says why the e-mail address stays in the imprint: the German duty, DDG § 5 Abs. 1 Nr. 2. A report of an
 * Austrian or Swiss site with that country's rules on words it by that country (`rules/area-wording.ts`), so it never cites a German statute.
 */
const ODR_EMAIL_SENTENCE: Record<Locale, string> = {
    de: "Die E-Mail-Adresse bleibt wegen DDG § 5 Abs. 1 Nr. 2 im Impressum.",
    en: "The e-mail address stays in the imprint because of DDG § 5(1) no. 2.",
};

/** The notice for the head of the legal results in the report. */
const KEYWORD_CHECK_NOTICE: Record<Locale, string> = {
    de: "Die Prüfungen zu Impressum, Datenschutzerklärung und Werbung suchen nach Wörtern und Formen im Seitentext. Sie sind eine Schlagwortsuche und keine Rechtsprüfung. Ein Ergebnis sagt, was die Suche gefunden hat, nicht was das Recht von dieser Seite verlangt.",
    en: "The checks on the imprint, the privacy policy and advertising look for words and shapes in the page text. They are a keyword search, not a legal review. A result says what the search found, not what the law requires of this site.",
};

export { KEYWORD_CHECK_NOTICE, KEYWORD_CHECK_SENTENCE, LEGAL_REVIEW_SENTENCE, ODR_EMAIL_SENTENCE };
