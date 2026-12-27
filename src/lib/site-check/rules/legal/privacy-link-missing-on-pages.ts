import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { missingOnPages } from "@/lib/site-check/rules/legal/reach";
import { ART_12, TWO_CLICKS } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyLinkMissingOnPagesRule: RuleDefinition<LegalInput> = {
    basis: [ART_12, TWO_CLICKS],
    evaluate: (input) => missingOnPages(input, "privacy"),
    fix: {
        change: {
            de: "Den Link zur Datenschutzerklärung in den Header oder Footer des gemeinsamen Seitenlayouts setzen, damit er auf jeder Seite steht. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Put the link to the privacy policy in the header or footer of the shared page layout so that it appears on every page. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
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
            de: "Der Quelltext mehrerer unterschiedlicher Seiten enthält denselben Link zur Datenschutzerklärung.",
            en: "The source of several different pages contains the same link to the privacy policy.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-link-missing-on-pages",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Von {count} gelesenen {count:Seite|Seiten} führt weder ein Link noch ein zweiter Klick über Startseite, Navigation, Rechtsseiten oder angeheftete Seiten zur Datenschutzerklärung (`{target}`). Betroffen: {listedDe}.",
            recommendation: [
                "Den Link zur Datenschutzerklärung in Kopf- oder Fußzeile aller Seiten setzen. Das Gesetz nennt keine Zahl von Klicks, zwei gelten als Richtwert.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Die Datenschutzerklärung ist von manchen Seiten nicht in zwei Klicks erreichbar",
        },
        en: {
            observation:
                "From {count} {count:page|pages} that {count:was|were} read, neither a link nor a second click through the start page, the navigation, the legal pages or the pinned pages leads to the privacy policy (`{target}`). Affected: {listedEn}.",
            recommendation: [
                "Put the privacy policy link in the header or footer of every page. The statute gives no number of clicks, two is a rule of thumb.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The privacy policy is not reachable from some pages within two clicks",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-reach",
};

export default privacyLinkMissingOnPagesRule;
