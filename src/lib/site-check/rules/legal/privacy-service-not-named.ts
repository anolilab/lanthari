import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notNamed } from "@/lib/site-check/rules/legal/services";
import { art13, DSK_POLICY_MATCHES_BANNER, HOST_TABLE } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyServiceNotNamedRule: RuleDefinition<LegalInput> = {
    basis: [DSK_POLICY_MATCHES_BANNER, HOST_TABLE, art13("1 Buchstabe e")],
    evaluate: (input) => notNamed("confirmed")(input),
    fix: {
        change: {
            de: "Jeden geladenen Dienst in der Datenschutzerklärung mit Zweck, Rechtsgrundlage und Empfänger aufführen oder den Dienst von der Seite entfernen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "List each loaded service in the privacy policy with purpose, legal basis and recipient, or remove the service from the site. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt jeden Dienst, dessen Host beim Laden der Seite in den Netzwerkanfragen erscheint, oder die Anfrage an ihn ist verschwunden.",
            en: "The privacy policy names every service whose host appears in the network requests when the page loads, or the request to it is gone.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-service-not-named",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Browser hat Hosts von {count} Diensten geladen, deren Namen in der Datenschutzerklärung `{url}` nicht per Textsuche gefunden wurden, und zwar {services}. Die Orientierungshilfe der Datenschutzkonferenz nennt in Rz. 40 abweichende Drittanbieter zwischen Banner und Erklärung als häufiges Problem. Die Hosts wurden beim Laden der Startseite gemessen, ein Dienst, der erst nach einem Klick lädt, fehlt in dieser Liste.",
            recommendation: [
                "Prüfen, ob die Dienste in der Datenschutzerklärung mit Zweck, Rechtsgrundlage und Empfänger stehen oder ob sie nicht mehr gebraucht werden.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Geladene Dienste stehen nicht in der Datenschutzerklärung",
        },
        en: {
            observation:
                "The browser loaded hosts of {count} services whose names were not found by text search in the privacy policy `{url}`, namely {services}. The guidance of the data protection conference names differing third parties between banner and policy as a common problem in no. 40. The hosts were measured while the start page loaded, a service that loads only after a click is not in this list.",
            recommendation: [
                "Check that the services are in the privacy policy with purpose, legal basis and recipient, or that they are no longer needed.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Loaded services are not in the privacy policy",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-privacy-services",
};

export default privacyServiceNotNamedRule;
