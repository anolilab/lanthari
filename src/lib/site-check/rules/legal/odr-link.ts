import type { LegalInput } from "@/lib/site-check/legal/input";
import { odrLinks } from "@/lib/site-check/rules/legal/dispute";
import { KEYWORD_CHECK_SENTENCE, ODR_EMAIL_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ODR_CLOSED } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const odrLinkRule: RuleDefinition<LegalInput> = {
    basis: ODR_CLOSED,
    evaluate: (input) => odrLinks(input),
    fix: {
        change: {
            de: "Den Link zur EU-Plattform für Online-Streitbeilegung aus Impressum, Bedingungen und Footer entfernen. Die E-Mail-Adresse bleibt im Impressum.",
            en: "Remove the link to the EU online dispute resolution platform from the imprint, the terms and the footer. The e-mail address stays in the imprint.",
        },
        location: "content",
        verify: {
            de: "Der Quelltext der Seiten enthält keinen Link auf die Plattform für Online-Streitbeilegung mehr.",
            en: "The source of the pages no longer contains a link to the online dispute resolution platform.",
        },
    },
    group: "legal-pages",
    id: "legal-odr-link",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht ein Link zur Plattform der EU für Online-Streitbeilegung. Die Plattform ist eingestellt. Beschwerden waren dort seit dem 20. März 2025 nicht mehr möglich, und die Verordnung (EU) Nr. 524/2013 ist seit dem 20. Juli 2025 aufgehoben. Zur rechtlichen Wirkung des Links hat die Prüfung keine Aussage.",
            recommendation: ["Den Link entfernen.", ODR_EMAIL_SENTENCE.de, KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Link zur Online-Streitbeilegung der EU, die eingestellt ist",
        },
        en: {
            observation:
                "`{url}` links to the EU platform for online dispute resolution. The platform is closed. Complaints could no longer be submitted there from 20 March 2025, and Regulation (EU) No 524/2013 has been repealed since 20 July 2025. The check makes no statement on the legal effect of the link.",
            recommendation: ["Remove the link.", ODR_EMAIL_SENTENCE.en, KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Link to the EU online dispute resolution platform, which is closed",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "legal-disputes",
};

export default odrLinkRule;
