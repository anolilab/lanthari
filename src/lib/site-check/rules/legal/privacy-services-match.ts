import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { allNamed } from "@/lib/site-check/rules/legal/services";
import { DSK_POLICY_MATCHES_BANNER, HOST_TABLE } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyServicesMatchRule: RuleDefinition<LegalInput> = {
    basis: [DSK_POLICY_MATCHES_BANNER, HOST_TABLE],
    evaluate: (input) => allNamed()(input),
    group: "legal-pages",
    id: "legal-privacy-services-match",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Browser hat Hosts von {count} bekannten Diensten geladen ({services}), und alle Namen kommen in der Datenschutzerklärung `{url}` vor. Hosts, die nicht in der Tabelle stehen, sind dabei nicht verglichen.",
            recommendation: ["Nichts zu tun.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Die geladenen Dienste stehen in der Datenschutzerklärung",
        },
        en: {
            observation:
                "The browser loaded hosts of {count} known services ({services}), and all their names appear in the privacy policy `{url}`. Hosts that are not in the table were not compared.",
            recommendation: ["Nothing to do.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The loaded services are in the privacy policy",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "legal-privacy-services",
};

export default privacyServicesMatchRule;
