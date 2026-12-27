import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notNamed } from "@/lib/site-check/rules/legal/services";
import { dsg19, HOST_TABLE } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The Swiss counterpart of `legal-privacy-service-not-named`: the same comparison of the hosts the browser measured with the names in the privacy
 * policy (the same table of known services, the same confident entries), with DSG Art. 19 Abs. 2 Bst. c as the basis. A policy that names a
 * category of recipients in place of the service is not recognised by the search, and the text says so.
 */
const privacyServiceNotNamedChRule: RuleDefinition<LegalInput> = {
    basis: [HOST_TABLE, dsg19("Abs. 2 Bst. c")],
    evaluate: (input) => notNamed("confirmed")(input),
    fix: {
        change: {
            de: "Jeden geladenen Dienst in der Datenschutzerklärung mit Zweck und Empfänger oder als Kategorie von Empfängern aufführen oder den Dienst von der Seite entfernen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "List each loaded service in the privacy policy with purpose and recipient, or as a category of recipients, or remove the service from the site. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Datenschutzerklärung nennt jeden Dienst, dessen Host beim Laden der Seite in den Netzwerkanfragen erscheint, oder ihre Kategorie, oder die Anfrage an ihn ist verschwunden.",
            en: "The privacy policy names every service whose host appears in the network requests when the page loads, or its category, or the request to it is gone.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-service-not-named-ch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Browser hat Hosts von {count} Diensten geladen, deren Namen in der Datenschutzerklärung `{url}` nicht per Textsuche gefunden wurden, und zwar {services}. Art. 19 Abs. 2 Bst. c DSG nennt gegebenenfalls die Empfängerinnen und Empfänger oder die Kategorien von Empfängerinnen und Empfängern, denen Personendaten bekanntgegeben werden. Die Hosts wurden beim Laden der Startseite gemessen, ein Dienst, der erst nach einem Klick lädt, fehlt in dieser Liste. Ob ein Host Personendaten erhält, sagt die Messung nicht, und nennt die Erklärung eine Kategorie statt des Dienstes, erkennt die Suche das nicht.",
            recommendation: [
                "Prüfen, ob die Dienste in der Datenschutzerklärung mit Zweck und Empfänger oder als Kategorie stehen oder ob sie nicht mehr gebraucht werden.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Geladene Dienste stehen nicht in der Datenschutzerklärung",
        },
        en: {
            observation:
                "The browser loaded hosts of {count} services whose names were not found by text search in the privacy policy `{url}`, namely {services}. Art. 19 para. 2 let. c DSG names, where applicable, the recipients or the categories of recipients to whom personal data is disclosed. The hosts were measured while the start page loaded, a service that loads only after a click is not in this list. The measurement does not say whether a host receives personal data, and if the policy names a category instead of the service, the search does not recognise that.",
            recommendation: [
                "Check that the services are in the privacy policy with purpose and recipient or as a category, or that they are no longer needed.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Loaded services are not in the privacy policy",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "medium",
    stepKey: "legal-privacy-ch",
};

export default privacyServiceNotNamedChRule;
