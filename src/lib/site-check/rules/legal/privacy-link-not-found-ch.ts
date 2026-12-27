import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { linkNotFound } from "@/lib/site-check/rules/legal/reach";
import { dsg19 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Swiss counterpart of `legal-privacy-link-not-found`: the same search for a link to a privacy policy, with DSG Art. 19 Abs. 1 as the basis. Without it the Swiss privacy rules report only that no privacy page was read. */
const privacyLinkNotFoundChRule: RuleDefinition<LegalInput> = {
    basis: [dsg19("Abs. 1")],
    evaluate: (input) => linkNotFound(input, "privacy"),
    fix: {
        change: {
            de: "Eine Datenschutzerklärung anlegen und im Footer jeder Seite verlinken. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Create a privacy policy and link it from the footer of every page. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<footer>\n  <a href="/datenschutz">Datenschutzerklärung</a>\n</footer>',
                language: "html",
                note: { de: "Der Link steht im Footer jeder Seite.", en: "The link sits in the footer of every page." },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Der Quelltext der Startseite und einer Unterseite enthält einen Link `<a>` auf die Datenschutzerklärung, die mit Status 200 antwortet.",
            en: "The source of the start page and of a subpage contains an `<a>` link to the privacy policy, which answers with status 200.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-link-not-found-ch",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf den gelesenen Seiten von `{url}` wurde kein Link gefunden, dessen Text oder Adresse auf eine Datenschutzerklärung hinweist. Art. 19 Abs. 1 DSG sagt, dass der Verantwortliche die betroffene Person angemessen über die Beschaffung von Personendaten informiert.",
            recommendation: [
                "Prüfen, ob eine Datenschutzerklärung besteht, und sie von jeder Seite aus verlinken, am besten in der Fußzeile. Ob die Information auf anderem Weg angemessen erfolgt, lässt sich per Textsuche nicht beurteilen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Kein Link zur Datenschutzerklärung gefunden",
        },
        en: {
            observation:
                "No link whose text or address points to a privacy policy was found on the pages read from `{url}`. Art. 19 para. 1 DSG says that the controller informs the person concerned appropriately about the collection of personal data.",
            recommendation: [
                "Check whether a privacy policy exists, and link it from every page, preferably in the footer. Whether the information is given appropriately in another way cannot be judged by text search.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No link to a privacy policy found",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "medium",
    stepKey: "legal-reach",
};

export default privacyLinkNotFoundChRule;
