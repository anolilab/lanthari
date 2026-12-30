import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { namedNotSeen } from "@/lib/site-check/rules/legal/services";
import { DSK_POLICY_MATCHES_BANNER, HOST_TABLE } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyServiceNotSeenRule: RuleDefinition<LegalInput> = {
    basis: [DSK_POLICY_MATCHES_BANNER, HOST_TABLE],
    evaluate: (input) => namedNotSeen()(input),
    fix: {
        change: {
            de: "In der Datenschutzerklärung prüfen, ob die genannten Dienste noch eingesetzt werden, und nicht mehr genutzte Dienste streichen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the privacy policy, check whether the named services are still in use and remove the ones no longer used. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Jeder in der Datenschutzerklärung genannte Dienst wird auf der Website tatsächlich eingebunden, auch nach einem Klick oder auf anderen Seiten.",
            en: "Every service named in the privacy policy is actually embedded on the site, also after a click or on other pages.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-service-not-seen",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Die Datenschutzerklärung `{url}` nennt {count} Dienste, deren Hosts der Browser beim Laden der Startseite nicht gesehen hat, nämlich {services}. Die Dienste laden möglicherweise erst nach einem Klick oder auf anderen Seiten.",
            recommendation: ["Prüfen, ob die Dienste noch eingesetzt werden, und die Erklärung sonst kürzen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Die Datenschutzerklärung nennt Dienste, die der Browser nicht geladen hat",
        },
        en: {
            observation:
                "The privacy policy `{url}` names {count} services whose hosts the browser did not see while the start page loaded, namely {services}. They may load only after a click or on other pages.",
            recommendation: ["Check whether the services are still in use and shorten the policy if not.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The privacy policy names services that the browser did not load",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy-services",
};

export default privacyServiceNotSeenRule;
