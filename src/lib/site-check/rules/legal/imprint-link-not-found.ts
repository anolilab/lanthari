import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { linkNotFound } from "@/lib/site-check/rules/legal/reach";
import { ddg5, TWO_CLICKS } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintLinkNotFoundRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(""), TWO_CLICKS],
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
    id: "legal-imprint-link-not-found",
    kind: "measured",
    messages: {
        de: {
            observation: "Auf den gelesenen Seiten von `{url}` wurde kein Link gefunden, dessen Text oder Adresse auf ein Impressum hinweist.",
            recommendation: [
                "Ein Impressum anlegen und von jeder Seite aus verlinken, am besten in der Fußzeile. Ob für den Dienst eine Anbieterkennzeichnung nach DDG § 5 nötig ist, hängt unter anderem davon ab, ob er geschäftsmäßig angeboten wird.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Kein Link zum Impressum gefunden",
        },
        en: {
            observation: "No link whose text or address points to an imprint was found on the pages read from `{url}`.",
            recommendation: [
                "Create an imprint and link it from every page, preferably in the footer. Whether the service needs provider details under DDG § 5 depends among other things on whether it is offered on a commercial basis.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No link to an imprint found",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "legal-reach",
};

export default imprintLinkNotFoundRule;
