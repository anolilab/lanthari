import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { linkNotFound } from "@/lib/site-check/rules/legal/reach";
import { ecg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Austrian counterpart of `legal-imprint-link-not-found`: the same search for a link to an imprint, with ECG § 5 Abs. 1 as the basis. Without it the Austrian imprint rules report only that no imprint page was read. */
const imprintLinkNotFoundAtRule: RuleDefinition<LegalInput> = {
    basis: [ecg5("")],
    evaluate: (input) => linkNotFound(input, "imprint"),
    fix: {
        change: {
            de: "Eine Impressumsseite anlegen und im Footer jeder Seite verlinken. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Create an imprint page and link it from the footer of every page. A lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<footer>\n  <a href="/impressum">Impressum</a>\n</footer>',
                language: "html",
                note: { de: "Der Link steht im Footer jeder Seite.", en: "The link sits in the footer of every page." },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Der Quelltext der Startseite und einer Unterseite enthält einen Link `<a>` mit dem Text Impressum auf eine Seite, die mit Status 200 antwortet.",
            en: "The source of the start page and of a subpage contains an `<a>` link with the text Imprint that leads to a page answering with status 200.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-link-not-found-at",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf den gelesenen Seiten von `{url}` wurde kein Link gefunden, dessen Text oder Adresse auf ein Impressum hinweist. ECG § 5 Abs. 1 nennt Informationen, die ein Diensteanbieter den Nutzern ständig leicht und unmittelbar zugänglich zur Verfügung zu stellen hat.",
            recommendation: [
                "Prüfen, ob es ein Impressum gibt, und es von jeder Seite aus verlinken, am besten in der Fußzeile. Ob der Dienst unter ECG § 5 fällt, lässt sich per Textsuche nicht beurteilen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Kein Link zum Impressum gefunden",
        },
        en: {
            observation:
                "No link whose text or address points to an imprint was found on the pages read from `{url}`. ECG § 5(1) names information that a service provider has to make available to users permanently, easily and directly accessible.",
            recommendation: [
                "Check whether there is an imprint, and link it from every page, preferably in the footer. Whether the service falls under ECG § 5 cannot be judged by text search.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No link to an imprint found",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "high",
    stepKey: "legal-reach",
};

export default imprintLinkNotFoundAtRule;
