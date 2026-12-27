import { guarded, notTested, STEP } from "@/lib/site-check/rules/consent/shared";
import { informationAndRefusal, isOtherLanguageStart, processingBeforeChoice } from "@/lib/site-check/rules/consent/switzerland";
import { CH_NOT_PRIOR_CONSENT, edoebCookieLeaflet, fmg45c } from "@/lib/site-check/rules/legal/sources";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * FMG Art. 45c: processing data on a device of someone else is allowed for telecommunication services, or when users are informed about the
 * processing and its purpose and told that they can refuse it. The rule looks at the start page before any click: when the browser stored something
 * or contacted a third-party host (what is left out is in `switzerland.ts`), it searches the page for an information text with a purpose and for a way
 * to refuse. A site that loads an analytics script before any choice and has both is not reported: the Act does not ask for prior consent, and the
 * rule never asks for it. Without a text found, the result is a text-search result, since the information may stand on a page this check did not read.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const processing = processingBeforeChoice(capture);

    if (processing.count === 0) {
        return [];
    }

    // The word lists are German: a start page in another language says nothing about whether it has an information text.
    if (isOtherLanguageStart(capture)) {
        return notTested(capture, "not-german");
    }

    const { hasInformation, hasRefusal } = informationAndRefusal(capture);

    return hasInformation && hasRefusal
        ? []
        : [
              {
                  state: "not-found-by-text-search",
                  values: { count: processing.count, examples: processing.examples, hasInformation: String(hasInformation), hasRefusal: String(hasRefusal) },
              },
          ];
};

const informationAndRefusalCh: RuleDefinition<ConsentCapture> = {
    basis: [fmg45c, edoebCookieLeaflet],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Die Besucher auf der Seite über die Bearbeitung und ihren Zweck informieren, etwa in einem Hinweis oder im Banner, und darauf hinweisen, dass sie die Bearbeitung ablehnen können, mit einem Weg dafür, etwa einer Schaltfläche zum Ablehnen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Inform visitors on the page about the processing and its purpose, for example in a notice or in the banner, and tell them that they can refuse the processing, with a way to do so, for example a button to refuse. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Die Startseite nennt, was gespeichert oder verfolgt wird und wozu, und bietet an, es abzulehnen.",
            en: "The start page says what is stored or tracked and what for, and offers a way to refuse it.",
        },
    },
    group: "consent",
    id: "consent-information-and-refusal-ch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Vor jedem Klick im Banner hat die Seite etwas auf dem Gerät gespeichert oder einen fremden Server kontaktiert, {count} Einträge, zum Beispiel `{examples}`. Auf der Startseite wurde per Textsuche nicht beides gefunden, nämlich ein Text, der die Bearbeitung mit ihrem Zweck nennt (gefunden: {hasInformation}), und ein Weg, sie abzulehnen (gefunden: {hasRefusal}). Art. 45c FMG nennt, dass die Benutzerinnen und Benutzer über die Bearbeitung und ihren Zweck informiert und darauf hingewiesen werden, dass sie die Bearbeitung ablehnen können. Der Beauftragte liest das als Information über nicht notwendige Cookies und ihren Zweck und als Möglichkeit, der Verwendung nicht zuzustimmen (Opt-out).",
            recommendation: `Prüfen, ob die Seite oder ihre Datenschutzerklärung die Bearbeitung mit ihrem Zweck nennt und einen Weg zum Ablehnen zeigt. Ein Hinweis auf einer anderen Seite wurde nicht gelesen. Gelesen wurde nur die Startseite, ohne die Einträge der Einwilligungslösung, ohne Einträge von Diensten für Einwilligung und Sicherheit, ohne Arbeitsspeicher eines Frameworks und ohne eigene Sitzungseinträge ohne Kennung. ${CH_NOT_PRIOR_CONSENT.de} ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Zu dem, was vor einer Entscheidung gespeichert oder geladen wird, wurde per Textsuche keine Information mit Weg zum Ablehnen gefunden",
        },
        en: {
            observation:
                "Before any click in the banner, the page stored something on the device or contacted a third-party server, {count} entries, for example `{examples}`. A text search of the start page did not find both, namely a text that names the processing with its purpose (found: {hasInformation}) and a way to refuse it (found: {hasRefusal}). Art. 45c FMG names that users are informed about the processing and its purpose and are told that they can refuse the processing. The commissioner reads this as information about cookies that are not needed and their purpose and as a possibility not to agree to their use (opt-out).",
            recommendation: `Check whether the page or its privacy policy names the processing with its purpose and shows a way to refuse. A notice on another page was not read. Only the start page was read, without the entries of the consent tool, without entries of consent and security services, without a framework's working storage and without the site's own session entries that hold no identifier. ${CH_NOT_PRIOR_CONSENT.en} ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "No information with a way to refuse was found by text search for what is stored or loaded before a choice",
        },
    },
    needsLegalReview: true,
    onlyIn: ["ch"],
    severity: "low",
    stepKey: STEP.informationCh,
};

export default informationAndRefusalCh;
