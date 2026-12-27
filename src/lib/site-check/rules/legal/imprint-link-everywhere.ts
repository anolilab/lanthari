import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { linkedOnEveryPage } from "@/lib/site-check/rules/legal/reach";
import { ddg5, TWO_CLICKS } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintLinkEverywhereRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(""), TWO_CLICKS],
    evaluate: (input) => linkedOnEveryPage(input, "imprint"),
    group: "legal-pages",
    id: "legal-imprint-link-everywhere",
    kind: "measured",
    messages: {
        de: {
            observation: "Alle {total} gelesenen Seiten enthalten einen Link zum Impressum (`{target}`).",
            recommendation: ["Nichts zu tun.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Das Impressum ist von jeder gelesenen Seite direkt verlinkt",
        },
        en: {
            observation: "All {total} pages read contain a link to the imprint (`{target}`).",
            recommendation: ["Nothing to do.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The imprint is linked directly from every page read",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "legal-reach",
};

export default imprintLinkEverywhereRule;
