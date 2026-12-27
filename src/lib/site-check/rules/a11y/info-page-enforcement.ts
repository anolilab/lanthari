import { bfsgRoute, bggModel } from "@/lib/site-check/rules/a11y/shared";
import partRule from "@/lib/site-check/rules/a11y/info-page-part";

/**
 * A01, part 8: the page that holds the accessibility information has no word for a complaint, conciliation or enforcement procedure, and none for the
 * market-surveillance authority. BGG § 12b Abs. 2 Nr. 3 asks the statement of a federal public body for a note on the conciliation procedure under § 16 BGG, with a
 * link to the conciliation body, which is taken here as a model. A private provider has no such duty. What a consumer can do against it is in the BFSG (read on
 * 2026-12-21): apply to the market-surveillance authority (§ 32) or to the conciliation body of § 16 BGG (§ 34), so a statement that names the authority or the
 * conciliation body points to a route that exists, and the words for the authority count here as well. Following the fix recipe therefore clears the note. Both sections are cited for the consumer's application (Abs. 1) only: the associations' routes (§ 32 Abs. 2, § 34 Abs. 3) are not
 * what a statement would point to. The rule counts under "BFSG and WCAG" in `rules/counts.ts` on purpose, as its basis cites the BFSG; the three model rules do not.
 */

const a11yInfoPageEnforcement = partRule("enforcement", {
    basis: [
        bggModel("Nr. 3", "Hinweis auf das Schlichtungsverfahren", "a note on the conciliation procedure"),
        bfsgRoute("§ 32", "Abs. 1"),
        bfsgRoute("§ 34", "Abs. 1"),
    ],
    fix: {
        change: {
            de: "Auf der Seite mit den Informationen zur Barrierefreiheit sagen, an wen man sich wenden kann, wenn eine Rückmeldung nicht zu einer Lösung führt, zum Beispiel an die zuständige Marktüberwachungsbehörde (Antrag nach § 32 BFSG) oder die Schlichtungsstelle nach § 16 BGG (Antrag nach § 34 BFSG). Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the page with the accessibility information, say whom to turn to when feedback does not lead to a solution, for example the responsible market-surveillance authority (application under § 32 BFSG) or the conciliation body under § 16 BGG (application under § 34 BFSG). A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Seite nennt die Marktüberwachungsbehörde, die Schlichtungsstelle oder ein anderes Verfahren für den Fall, dass eine Rückmeldung nicht zu einer Lösung führt.",
            en: "The text of the page names the market-surveillance authority, the conciliation body or another procedure for when feedback does not lead to a solution.",
        },
    },
    id: "a11y-info-page-enforcement",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde per Textsuche kein Wort gefunden, das die Marktüberwachungsbehörde oder ein Beschwerde-, Schlichtungs- oder Durchsetzungsverfahren nennt. Die Erklärung zur Barrierefreiheit einer öffentlichen Stelle des Bundes enthält nach § 12b Abs. 2 Nr. 3 BGG einen Hinweis auf das Schlichtungsverfahren mit einem Link zur Schlichtungsstelle. Das ist eine Pflicht dieser Stellen und steht nicht in Anlage 3 BFSG. Ein Verbraucher, der geltend macht, dass ein Wirtschaftsakteur das BFSG nicht einhält und er die Dienstleistung deshalb nicht oder nur eingeschränkt nutzen kann, kann nach § 32 BFSG bei der Marktüberwachungsbehörde ein Verfahren beantragen und nach § 34 BFSG einen Antrag bei der Schlichtungsstelle nach § 16 BGG stellen. Ein Hinweis darauf ist ein Muster, dem die Erklärung eines privaten Anbieters folgen kann. Andere Seiten und Dokumente hat die Prüfung nicht gelesen.",
            recommendation:
                "Prüfen, ob die Seite sagt, an wen man sich wenden kann, wenn eine Rückmeldung nicht zu einer Lösung führt, und das ergänzen, wenn der Betreiber diesem Muster folgen will. Die Textsuche ersetzt keine Prüfung durch eine Fachperson.",
            title: "Auf der Seite wurde per Textsuche kein Wort für ein Beschwerde- oder Schlichtungsverfahren gefunden",
        },
        en: {
            observation:
                "By text search, no word was found on `{url}` that names the market-surveillance authority or a complaint, conciliation or enforcement procedure. The accessibility statement of a federal public body holds under § 12b(2) no. 3 BGG a note on the conciliation procedure with a link to the conciliation body. That is a duty of those bodies and is not in Annex 3 of the BFSG. A consumer who claims that an economic operator breaches the BFSG and who therefore cannot use the service, or only to a limited extent, can ask the market-surveillance authority to open proceedings under § 32 BFSG and apply to the conciliation body under § 16 BGG under § 34 BFSG. A note on that is a model that the statement of a private provider can follow. The check did not read other pages and documents.",
            recommendation:
                "Check whether the page says whom to turn to when feedback does not lead to a solution, and add it if the operator wants to follow this model. The text search does not replace a review by a specialist.",
            title: "By text search, no word was found on the page for a complaint or conciliation procedure",
        },
    },
});

export default a11yInfoPageEnforcement;
