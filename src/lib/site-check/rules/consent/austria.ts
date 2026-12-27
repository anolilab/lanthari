import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { dsbDecision, tkg165, TKG_INFERENCE_SENTENCE } from "@/lib/site-check/rules/legal/sources";
import type { Basis, Locale } from "@/lib/site-check/types";

/**
 * What the Austrian consent rules (`onlyIn: ["at"]`) have in common: the sources, and the sentences their recommendations carry. They run on the
 * same capture as the German rules and use the same detection (each takes the evaluator of its German counterpart), so what a site is measured
 * for is the same. What differs is the basis: TKG 2021 § 165 Abs. 3 and the decision of the data protection authority, not the TDDDG and the DSK.
 *
 * Neither text names cookies. The rules observe what a browser measured and ask the owner to check the exception the same paragraph names. The
 * German rules have no table of what is needed either (they leave out only the consent tool's own entries and a framework's working storage),
 * so the exception is not assessed here, and a result says so.
 */

/** The sources of a rule that looks at what loads or is stored before a choice: the paragraph, and the decision that lists it among its norms. */
const BEFORE_CHOICE_BASIS: Basis[] = [tkg165, dsbDecision("norms")];

/** The sentence about the paragraph's exception: the two cases it names, with the condition the Act gives the second, and that the rule did not assess it. In German without a colon, as the writing rules ask. */
const EXCEPTION_SENTENCE: Record<Locale, string> = {
    de: "Der Absatz nimmt eine technische Speicherung oder einen Zugang aus, wenn der alleinige Zweck die Übertragung einer Nachricht ist, und eine, die erforderlich ist, damit der Anbieter einen vom Nutzer ausdrücklich gewünschten Dienst zur Verfügung stellen kann. Ob das hier zutrifft, wurde nicht geprüft.",
    en: "The paragraph excepts technical storage or access whose sole purpose is the transmission of a message, and storage or access that is required so that the provider can make available a service the user has expressly asked for. Whether that applies here was not assessed.",
};

/** What the paragraph asks of consent, as the observations of the rules about what loads or appears before a choice say it. */
const TKG_CONSENT_SENTENCE: Record<Locale, string> = {
    de: "Nach § 165 Abs. 3 TKG 2021 ist die Ermittlung der dort genannten Daten an eine Einwilligung geknüpft, die der Nutzer „aktiv und auf Grundlage von klaren und umfassenden Informationen“ erteilt hat.",
    en: 'Under § 165 para. 3 TKG 2021, collecting the data it refers to is tied to consent that the user gave "actively and on the basis of clear and comprehensive information".',
};

/** For a connection to another server and for something added later: whether the paragraph speaks of that at all is not settled by its wording. */
const CONNECTION_SENTENCE: Record<Locale, string> = {
    de: "Ob und wie der Absatz für eine Verbindung zu einem fremden Server gilt, wurde nicht geprüft.",
    en: "Whether and how the paragraph applies to a connection to another server was not assessed.",
};

/** The part of the recommendation every Austrian consent rule ends with. */
const closing = (locale: Locale): string => `${TKG_INFERENCE_SENTENCE[locale]} ${LEGAL_REVIEW_SENTENCE[locale]}`;

export { BEFORE_CHOICE_BASIS, closing, CONNECTION_SENTENCE, EXCEPTION_SENTENCE, TKG_CONSENT_SENTENCE };
