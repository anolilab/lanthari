import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { missingOnPages } from "@/lib/site-check/rules/legal/reach";
import { ddg5, TWO_CLICKS } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintLinkMissingOnPagesRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(""), TWO_CLICKS],
    evaluate: (input) => missingOnPages(input, "imprint"),
    fix: {
        change: {
            de: "Den Link zum Impressum in den Header oder Footer des gemeinsamen Seitenlayouts setzen, damit er auf jeder Seite steht. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Put the link to the imprint in the header or footer of the shared page layout so that it appears on every page. A lawyer decides and approves it. A draft can be written before that.",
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
            de: "Der Quelltext mehrerer unterschiedlicher Seiten enthält denselben Link zum Impressum.",
            en: "The source of several different pages contains the same link to the imprint.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-link-missing-on-pages",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Von {count} gelesenen {count:Seite|Seiten} führt weder ein Link noch ein zweiter Klick über Startseite, Navigation, Rechtsseiten oder angeheftete Seiten zum Impressum (`{target}`). Betroffen: {listedDe}.",
            recommendation: [
                "Den Link zum Impressum in Kopf- oder Fußzeile aller Seiten setzen. Das Gesetz nennt keine Zahl von Klicks, zwei gelten als Richtwert.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Das Impressum ist von manchen Seiten nicht in zwei Klicks erreichbar",
        },
        en: {
            observation:
                "From {count} {count:page|pages} that {count:was|were} read, neither a link nor a second click through the start page, the navigation, the legal pages or the pinned pages leads to the imprint (`{target}`). Affected: {listedEn}.",
            recommendation: [
                "Put the imprint link in the header or footer of every page. The statute gives no number of clicks, two is a rule of thumb.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The imprint is not reachable from some pages within two clicks",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-reach",
};

export default imprintLinkMissingOnPagesRule;
