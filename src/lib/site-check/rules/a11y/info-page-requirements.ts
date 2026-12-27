import { INFORMATION_REQUIREMENTS_BASIS } from "@/lib/site-check/rules/a11y/shared";
import partRule from "@/lib/site-check/rules/a11y/info-page-part";

/**
 * A01, part 5: the page that holds the accessibility information has no word that describes how the service meets the accessibility requirements
 * (BFSG Anlage 3 Nr. 1 c: "eine Beschreibung, wie die Dienstleistung die einschlägigen ... Barrierefreiheitsanforderungen erfüllt", where applicable).
 * The words are WCAG, EN 301 549, the requirements themselves and words for conformity (`information-page.ts`). A hit does not say the description is
 * right or complete, and a miss does not say it is absent: it may be on a page that was not read.
 */

const a11yInfoPageRequirements = partRule("requirements", {
    basis: [INFORMATION_REQUIREMENTS_BASIS],
    fix: {
        change: {
            de: "Auf der Seite mit den Informationen zur Barrierefreiheit beschreiben, wie die Dienstleistung die Barrierefreiheitsanforderungen erfüllt, zum Beispiel mit der Norm, nach der geprüft wurde, dem Stand der Umsetzung und dem Datum der letzten Prüfung. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the page with the accessibility information, describe how the service meets the accessibility requirements, for example with the standard it was checked against, the state of the implementation and the date of the last check. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Seite beschreibt, wie die Dienstleistung die Barrierefreiheitsanforderungen erfüllt, und nennt die Norm, nach der geprüft wurde.",
            en: "The text of the page describes how the service meets the accessibility requirements and names the standard it was checked against.",
        },
    },
    id: "a11y-info-page-requirements",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde per Textsuche kein Wort gefunden, das beschreibt, wie die Dienstleistung die Barrierefreiheitsanforderungen erfüllt, etwa WCAG, BITV, EN 301 549, Anforderungen oder Konformität. Anlage 3 Nr. 1 Buchstabe c BFSG nennt als Teil der Informationen, soweit anwendbar, eine Beschreibung, wie die Dienstleistung die einschlägigen Barrierefreiheitsanforderungen erfüllt. Ob die Beschreibung vollständig und richtig ist, hat die Prüfung nicht beurteilt. Andere Seiten und Dokumente hat die Prüfung nicht gelesen.",
            recommendation:
                "Prüfen, ob die Seite beschreibt, wie die Dienstleistung die Barrierefreiheitsanforderungen erfüllt, und das, soweit anwendbar, ergänzen. Die Textsuche ersetzt keine Prüfung durch eine Fachperson.",
            title: "Auf der Seite wurde per Textsuche kein Wort dafür gefunden, wie die Anforderungen erfüllt werden",
        },
        en: {
            observation:
                "By text search, no word was found on `{url}` that describes how the service meets the accessibility requirements, for example WCAG, BITV, EN 301 549, requirements or conformance. Annex 3 no. 1 letter c of the BFSG lists, where applicable, a description of how the service meets the relevant accessibility requirements as part of the information. The check did not judge whether the description is complete and correct. It did not read other pages and documents.",
            recommendation:
                "Check whether the page describes how the service meets the accessibility requirements, and add it where applicable. The text search does not replace a review by a specialist.",
            title: "By text search, no word was found on the page for how the requirements are met",
        },
    },
});

export default a11yInfoPageRequirements;
