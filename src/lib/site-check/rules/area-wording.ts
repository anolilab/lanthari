import { STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";
import type { CountryArea } from "@/lib/site-check/legal-area";
import { SERVICE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import { ODR_EMAIL_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { behig6 } from "@/lib/site-check/rules/legal/sources";
import { DSG_8_DSV_1_3, DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { Basis, Locale, MessageSet } from "@/lib/site-check/types";

/**
 * The few places where a report of a country whose own rules are on words a source or a sentence by that country. The accessibility
 * rules run in every area and cite the German BFSG; on an Austrian report that is not the statute that applies, so it shows the BaFG.
 * The rules themselves do not change: the report swaps the source and the sentence when it is built (`report/model.ts`), only for a
 * country whose rules are on, so a report made without them, and every German report, is the report it always was.
 *
 * The Swiss report takes BehiG Art. 6 (read on 2026-12-11), which names no technical standard either. The BaFG sources are the ones quoted in `rules/legal/sources.ts` (Anlage 1, 3. Abschnitt lit. c, read on 2026-12-13): the Anlage names the
 * four principles of perceivable, operable, understandable and robust and no technical standard, so no text here says that a WCAG finding
 * breaches the Act.
 */

const BAFG_ANLAGE_1: Basis = {
    kind: "statute",
    readOn: "2026-12-13",
    reference: "BaFG Anlage 1, 3. Abschnitt lit. c, die Anlage nennt keine technische Norm",
    referenceEn: "BaFG Annex 1, section 3 (c), the Annex names no technical standard",
    url: "https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20012316&Anlage=1",
};

const AT_STANDARD_LINE: Record<Locale, string> = {
    de: "Anlage 1 des BaFG nennt für Websites keine technische Norm. Nach § 5 BaFG gilt die Erfüllung der Anforderungen als vermutet, wenn harmonisierte Normen eingehalten werden. Diese Prüfung nimmt WCAG 2.1 AA als Grundlage und sagt damit nicht, ob eine Anforderung des BaFG erfüllt ist.",
    en: "Annex 1 of the BaFG names no technical standard for websites. Under § 5 BaFG, conformity with the requirements is presumed where harmonised standards are met. This check uses WCAG 2.1 AA as its baseline and so does not say whether a requirement of the BaFG is met.",
};

const CH_STANDARD_LINE: Record<Locale, string> = {
    de: "Art. 6 des BehiG nennt keine technische Norm. Diese Prüfung nimmt WCAG 2.1 AA als Grundlage und sagt damit nicht, ob eine Anforderung des BehiG erfüllt ist.",
    en: "Art. 6 of the BehiG names no technical standard. This check uses WCAG 2.1 AA as its baseline and so does not say whether a requirement of the BehiG is met.",
};

/** The sentence of `legal-odr-link` about the e-mail address in the imprint, by the Austrian statute. */
const AT_ODR_EMAIL_SENTENCE: Record<Locale, string> = {
    de: "Die E-Mail-Adresse bleibt im Impressum, ECG § 5 Abs. 1 Z 3 nennt die elektronische Postadresse unter den Angaben für eine rasche und unmittelbare Verbindung.",
    en: "The e-mail address stays in the imprint; ECG § 5(1) item 3 names the electronic mail address among the details for quick and direct contact.",
};

/** The same for a Swiss report: no statute, since the UWG article on the identity and contact address is about offers in electronic commerce and the rule is not. */
const CH_ODR_EMAIL_SENTENCE: Record<Locale, string> = {
    de: "Die E-Mail-Adresse bleibt im Impressum.",
    en: "The e-mail address stays in the imprint.",
};

/** The sources a country's report shows in place of another source, by the reference of the source it replaces. */
const BASIS_SWAPS: Readonly<Partial<Record<CountryArea, ReadonlyMap<string, Basis>>>> = {
    at: new Map([[SERVICE_BASIS.reference, BAFG_ANLAGE_1]]),
    ch: new Map([
        [SERVICE_BASIS.reference, behig6],
        [DSGVO_32.reference, DSG_8_DSV_1_3],
    ]),
};

/** The sentences a country's report words by the country: what the sentence says elsewhere, and what it says there. */
const SENTENCE_SWAPS: Readonly<Partial<Record<CountryArea, ReadonlyArray<{ from: Record<Locale, string>; to: Record<Locale, string> }>>>> = {
    at: [
        { from: STANDARD_LINE, to: AT_STANDARD_LINE },
        { from: ODR_EMAIL_SENTENCE, to: AT_ODR_EMAIL_SENTENCE },
    ],
    ch: [
        { from: STANDARD_LINE, to: CH_STANDARD_LINE },
        { from: ODR_EMAIL_SENTENCE, to: CH_ODR_EMAIL_SENTENCE },
    ],
};

/** The sources of a finding as the report of `countries` shows them. */
const basisFor = (basis: ReadonlyArray<Basis>, countries: ReadonlyArray<CountryArea>): Basis[] =>
    basis.map((entry) => countries.map((country) => BASIS_SWAPS[country]?.get(entry.reference)).find((swap) => swap !== undefined) ?? entry);

/** The text of a rule as the report of `countries` words it. */
const messagesFor = (messages: MessageSet, locale: Locale, countries: ReadonlyArray<CountryArea>): MessageSet => {
    const swaps = countries.flatMap((country) => SENTENCE_SWAPS[country] ?? []);
    const worded = (text: string): string => swaps.reduce((result, { from, to }) => result.replaceAll(from[locale], to[locale]), text);

    return swaps.length === 0
        ? messages
        : { observation: worded(messages.observation), recommendation: worded(messages.recommendation), title: worded(messages.title) };
};

export { AT_ODR_EMAIL_SENTENCE, AT_STANDARD_LINE, BAFG_ANLAGE_1, basisFor, CH_ODR_EMAIL_SENTENCE, CH_STANDARD_LINE, messagesFor };
