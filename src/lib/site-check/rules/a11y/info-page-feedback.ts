import { bggModel } from "@/lib/site-check/rules/a11y/shared";
import partRule from "@/lib/site-check/rules/a11y/info-page-part";

/**
 * A01, part 7: the page that holds the accessibility information has no word for a way to report barriers or ask questions about accessibility. Not a duty
 * under BFSG Anlage 3. BGG § 12b Abs. 2 Nr. 2 asks it of the statement of a federal public body ("eine unmittelbar zugängliche barrierefrei gestaltete
 * Möglichkeit, elektronisch Kontakt aufzunehmen, um noch bestehende Barrieren mitzuteilen und um Informationen zur Umsetzung der Barrierefreiheit zu
 * erfragen"), taken here as a model. A mail address counts as a word, so a page with a mail address in its footer is not asked.
 */

const a11yInfoPageFeedback = partRule("feedback", {
    basis: [bggModel("Nr. 2", "Kontakt für Rückmeldungen zu Barrieren", "a contact for feedback on barriers")],
    fix: {
        change: {
            de: "Auf der Seite mit den Informationen zur Barrierefreiheit eine Möglichkeit nennen, noch bestehende Barrieren zu melden und Fragen zur Barrierefreiheit zu stellen, zum Beispiel eine E-Mail-Adresse, ein barrierefreies Formular oder eine Telefonnummer. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the page with the accessibility information, name a way to report remaining barriers and to ask questions about accessibility, for example a mail address, an accessible form or a phone number. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Seite nennt eine Möglichkeit, Barrieren zu melden und Fragen zur Barrierefreiheit zu stellen.",
            en: "The text of the page names a way to report barriers and to ask questions about accessibility.",
        },
    },
    id: "a11y-info-page-feedback",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde per Textsuche kein Wort gefunden, das einen Weg nennt, Barrieren zu melden oder Fragen zur Barrierefreiheit zu stellen, und auch keine E-Mail-Adresse, kein Telefon und kein mailto- oder tel-Link. Die Erklärung zur Barrierefreiheit einer öffentlichen Stelle des Bundes enthält nach § 12b Abs. 2 Nr. 2 BGG eine unmittelbar zugängliche, barrierefrei gestaltete Möglichkeit, elektronisch Kontakt aufzunehmen, um noch bestehende Barrieren mitzuteilen und um Informationen zur Umsetzung der Barrierefreiheit zu erfragen. Das ist eine Pflicht dieser Stellen und steht nicht in Anlage 3 BFSG. Es ist ein Muster, dem die Erklärung eines privaten Anbieters folgen kann. Andere Seiten und Dokumente hat die Prüfung nicht gelesen.",
            recommendation:
                "Prüfen, ob die Seite einen Weg nennt, Barrieren zu melden und Fragen zu stellen, und das ergänzen, wenn der Betreiber diesem Muster folgen will. Die Textsuche ersetzt keine Prüfung durch eine Fachperson.",
            title: "Auf der Seite wurde per Textsuche kein Wort für einen Weg gefunden, Barrieren zu melden",
        },
        en: {
            observation:
                "By text search, no word was found on `{url}` that names a way to report barriers or to ask questions about accessibility, and no mail address, phone number or mailto or tel link either. The accessibility statement of a federal public body holds under § 12b(2) no. 2 BGG an immediately accessible, accessibly designed way to make contact electronically, to report remaining barriers and to ask for information on how accessibility is implemented. That is a duty of those bodies and is not in Annex 3 of the BFSG. It is a model that the statement of a private provider can follow. The check did not read other pages and documents.",
            recommendation:
                "Check whether the page names a way to report barriers and ask questions, and add it if the operator wants to follow this model. The text search does not replace a review by a specialist.",
            title: "By text search, no word was found on the page for a way to report barriers",
        },
    },
});

export default a11yInfoPageFeedback;
