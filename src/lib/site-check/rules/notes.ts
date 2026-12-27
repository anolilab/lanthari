import { CONSENT_RULES_HEADER, CONSENT_RULES_NOTE } from "@/lib/site-check/rules/consent/notice";
import { KEYWORD_CHECK_NOTICE } from "@/lib/site-check/rules/legal/notice";
import PERFORMANCE_NOTICE from "@/lib/site-check/rules/performance/notice";
import AI_NOTICE from "@/lib/site-check/rules/ai/notice";
import type { CountryArea } from "@/lib/site-check/legal-area";
import type { Group, Locale } from "@/lib/site-check/types";

/**
 * What a reader needs to know about how far the results of a rule group reach, for the groups that have such a note, in the
 * order the report shows them. The report adds a group's notes when the group has a result. A new group with a note is
 * listed here and nowhere else.
 */
const GROUP_NOTES: Partial<Record<Group, ReadonlyArray<Record<Locale, string>>>> = {
    ai: [AI_NOTICE],
    consent: [CONSENT_RULES_HEADER, CONSENT_RULES_NOTE],
    "legal-pages": [KEYWORD_CHECK_NOTICE],
    performance: [PERFORMANCE_NOTICE],
};

/**
 * The note on how far the accessibility results reach in a report of an Austrian site whose country rules are on. Anlage 1 of the BaFG, read on
 * 2026-12-13, asks that websites be made perceivable, operable, understandable and robust ("wahrnehmbar, bedienbar, verständlich und robust",
 * 3. Abschnitt lit. c) and names no technical standard, so an automated probe is an observation against those four principles and no statement that
 * a requirement of the Act is or is not met.
 */
const AT_ACCESSIBILITY_NOTE: Record<Locale, string> = {
    de: "Die Prüfungen zur Barrierefreiheit laufen als Beobachtungen zu den vier Grundsätzen wahrnehmbar, bedienbar, verständlich und robust, die Anlage 1 des BaFG für Websites nennt. Das BaFG nennt dafür keine technische Norm wie WCAG. Nach § 5 BaFG gilt die Erfüllung der Anforderungen als vermutet, wenn harmonisierte Normen eingehalten werden. Ein Ergebnis sagt nicht, ob eine Anforderung des BaFG erfüllt ist.",
    en: "The accessibility checks run as observations against the four principles of perceivable, operable, understandable and robust that Annex 1 of the BaFG names for websites. The BaFG names no technical standard such as WCAG for them. Under § 5 BaFG, conformity with the requirements is presumed where harmonised standards are met. A result does not say whether a requirement of the BaFG is met.",
};

/**
 * The notes of a report of a Swiss site whose country rules are on. BehiG Art. 6, read on 2026-12-11, forbids private providers of public services to
 * discriminate against disabled people and names no technical standard, so an automated probe is an observation and its severity is the check's own
 * ranking, not a legal one. The cookie observations follow FMG Art. 45c, which asks for information and a way to refuse and not for prior consent.
 */
const CH_ACCESSIBILITY_NOTE: Record<Locale, string> = {
    de: "Die Prüfungen zur Barrierefreiheit laufen als Beobachtungen ohne rechtliche Schwere. Art. 6 BehiG nennt Private, die Dienstleistungen öffentlich anbieten, und sagt, dass sie Behinderte nicht auf Grund ihrer Behinderung diskriminieren dürfen. Der Artikel nennt keine technische Norm wie WCAG. Die Schwere eines Ergebnisses ist die Einstufung dieser Prüfung und sagt nicht, ob eine Anforderung des BehiG erfüllt ist.",
    en: "The accessibility checks run as observations without a legal severity. Art. 6 BehiG names private providers of public services and says that they may not discriminate against disabled people on the ground of their disability. The Article names no technical standard such as WCAG. The severity of a result is this check's own ranking and does not say whether a requirement of the BehiG is met.",
};

const CH_CONSENT_NOTE: Record<Locale, string> = {
    de: "Die Beobachtungen zu Cookies und ähnlichen Technologien betreffen die Information über die Bearbeitung und das Ablehnen, wie Art. 45c FMG sie nennt, und nicht eine vorgängige Zustimmung. Wo der Beauftragte eine vorgängige, ausdrückliche Zustimmung erwartet, stellt die Prüfung nur eine Frage an den Betreiber.",
    en: "The observations about cookies and similar technologies are about information on the processing and the right to refuse, as Art. 45c FMG names them, and not about prior consent. Where the commissioner expects prior express consent, the check only asks the operator a question.",
};

/** Notes that belong to a group only in a report of a country whose own rules are on (`areaRules` of the report). */
const COUNTRY_NOTES: Readonly<Partial<Record<CountryArea, Partial<Record<Group, ReadonlyArray<Record<Locale, string>>>>>>> = {
    at: { accessibility: [AT_ACCESSIBILITY_NOTE] },
    ch: { accessibility: [CH_ACCESSIBILITY_NOTE], consent: [CH_CONSENT_NOTE] },
};

export { AT_ACCESSIBILITY_NOTE, CH_ACCESSIBILITY_NOTE, CH_CONSENT_NOTE, COUNTRY_NOTES };
export default GROUP_NOTES;
