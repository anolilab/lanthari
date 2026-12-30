import { bggModel } from "@/lib/site-check/rules/a11y/shared";
import partRule from "@/lib/site-check/rules/a11y/info-page-part";

/**
 * A01, part 6: the page that holds the accessibility information has no word for content that is not accessible or for known barriers. This is not a duty
 * of a provider under the BFSG: Anlage 3 lists no such part. It is a part of the statement that BGG § 12b Abs. 2 Nr. 1 asks of federal public bodies
 * (the parts of the content that are not fully accessible, the reasons, and accessible alternatives), taken here as a model. The rule says so in its text.
 */

const a11yInfoPageBarriers = partRule("barriers", {
    basis: [bggModel("Nr. 1", "nicht barrierefreie Inhalte, Gründe und Alternativen", "content that is not accessible, the reasons and alternatives")],
    fix: {
        change: {
            de: "Auf der Seite mit den Informationen zur Barrierefreiheit die bekannten Barrieren nennen, also die Teile, die nicht vollständig barrierefrei sind, die Gründe und, wenn es sie gibt, barrierefreie Alternativen, oder sagen, dass keine bekannt sind. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the page with the accessibility information, name the known barriers, that is the parts that are not fully accessible, the reasons and, where there are any, accessible alternatives, or say that none are known. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Seite nennt die bekannten Barrieren mit Gründen und Alternativen oder sagt, dass keine bekannt sind.",
            en: "The text of the page names the known barriers with reasons and alternatives, or says that none are known.",
        },
    },
    id: "a11y-info-page-barriers",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde per Textsuche kein Wort gefunden, das nicht barrierefreie Inhalte oder bekannte Barrieren nennt, und auch keines, das vollständige Barrierefreiheit erklärt. Die Erklärung zur Barrierefreiheit einer öffentlichen Stelle des Bundes nennt nach § 12b Abs. 2 Nr. 1 BGG die Teile des Inhalts, die nicht vollständig barrierefrei sind, mit den Gründen und gegebenenfalls barrierefreien Alternativen, und zwar für den Fall, dass ausnahmsweise keine vollständig barrierefreie Gestaltung erfolgt ist. Das ist eine Pflicht dieser Stellen und steht nicht in Anlage 3 BFSG. Es ist ein Muster, dem die Erklärung eines privaten Anbieters folgen kann. Andere Seiten und Dokumente hat die Prüfung nicht gelesen.",
            recommendation:
                "Prüfen, ob die Seite die bekannten Barrieren nennt oder sagt, dass keine bekannt sind, und das ergänzen, wenn der Betreiber diesem Muster folgen will. Die Textsuche ersetzt keine Prüfung durch eine Fachperson.",
            title: "Auf der Seite wurde per Textsuche kein Wort für bekannte Barrieren gefunden",
        },
        en: {
            observation:
                "By text search, no word was found on `{url}` that names content that is not accessible or known barriers, and none that declares full accessibility. The accessibility statement of a federal public body names under § 12b(2) no. 1 BGG the parts of the content that are not fully accessible, with the reasons and, where there are any, accessible alternatives, for the case that the design is exceptionally not fully accessible. That is a duty of those bodies and is not in Annex 3 of the BFSG. It is a model that the statement of a private provider can follow. The check did not read other pages and documents.",
            recommendation:
                "Check whether the page names the known barriers or says that none are known, and add it if the operator wants to follow this model. The text search does not replace a review by a specialist.",
            title: "By text search, no word was found on the page for known barriers",
        },
    },
});

export default a11yInfoPageBarriers;
