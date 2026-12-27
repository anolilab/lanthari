import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notNamed } from "@/lib/site-check/rules/legal/services";
import { art13, DSK_POLICY_MATCHES_BANNER, HOST_TABLE } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyServicePossiblyNotNamedRule: RuleDefinition<LegalInput> = {
    basis: [DSK_POLICY_MATCHES_BANNER, HOST_TABLE, art13("1 Buchstabe e")],
    evaluate: (input) => notNamed("unconfirmed")(input),
    fix: {
        change: {
            de: "Prüfen, ob die geladenen Hosts zu den genannten Diensten gehören, und die Dienste gegebenenfalls in der Datenschutzerklärung aufführen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Check whether the loaded hosts belong to the named services and, if so, list the services in the privacy policy. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Für jeden geladenen Host ist geklärt, zu welchem Dienst er gehört, und der Dienst steht, falls nötig, in der Datenschutzerklärung.",
            en: "For each loaded host it is established which service it belongs to, and the service is listed in the privacy policy where needed.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-service-possibly-not-named",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Browser hat Hosts geladen, die möglicherweise zu {count} Diensten gehören, deren Namen in `{url}` nicht gefunden wurden, nämlich {services}. Die Zuordnung der Hosts zu den Diensten ist nicht bestätigt.",
            recommendation: [
                "Prüfen, ob die Hosts zu diesen Diensten gehören und ob sie in der Datenschutzerklärung stehen müssten.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Geladene Dienste stehen möglicherweise nicht in der Datenschutzerklärung",
        },
        en: {
            observation:
                "The browser loaded hosts that possibly belong to {count} services whose names were not found in `{url}`, namely {services}. The assignment of the hosts to the services is not confirmed.",
            recommendation: [
                "Check whether the hosts belong to these services and whether they would have to be in the privacy policy.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Loaded services are possibly not in the privacy policy",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-privacy-services",
};

export default privacyServicePossiblyNotNamedRule;
