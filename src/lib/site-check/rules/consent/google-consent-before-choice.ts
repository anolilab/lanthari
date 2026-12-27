import { truncateQuote } from "@/lib/site-check/message";
import { GOOGLE_CONSENT_MODE_BASIS, GOOGLE_GCS_BASIS, GOOGLE_GCS_VALUES_BASIS } from "@/lib/site-check/rules/consent/google-basis";
import { googleSignals, isDenying } from "@/lib/site-check/rules/consent/google-signal";
import { dsgvo, dsk, guarded, requestsOf, STEP, tdddg, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * Before any choice in the banner, a request to a Google measurement host carries a `gcs` that denies ad and analytics
 * storage. That is the advanced implementation of consent mode: the tags run before the choice and send pings without
 * cookies. The rule names the fact and asks the owner whether it is intended, and states no verdict.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const denying = googleSignals(requestsOf(capture, "none", "first-load")).filter((signal) => isDenying(signal));

    return uniqueBy(denying, (signal) => signal.host).map((signal): RuleResult => {
        return {
            state: "owner-question",
            values: { count: denying.filter((entry) => entry.host === signal.host).length, gcs: truncateQuote(signal.gcs), host: truncateQuote(signal.host) },
        };
    });
};

const googleConsentModeBeforeChoice: RuleDefinition<ConsentCapture> = {
    basis: [tdddg("§ 25 Abs. 1"), dsgvo("Art. 6 Abs. 1"), dsk("Rz. 101"), GOOGLE_CONSENT_MODE_BASIS, GOOGLE_GCS_BASIS, GOOGLE_GCS_VALUES_BASIS],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Entscheiden, ob die Google-Tags schon vor der Auswahl im Banner laufen sollen (erweiterte Implementierung des Einwilligungsmodus) oder erst nach der Zustimmung (einfache Implementierung). Soll nichts vor der Auswahl gesendet werden, die Google-Tags erst nach der Zustimmung laden. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Decide whether the Google tags should run before the choice in the banner (the advanced implementation of consent mode) or only after consent (the basic implementation). If nothing is to be sent before the choice, load the Google tags only after consent is given. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Wurde die einfache Implementierung gewählt, gibt es vor einem Klick im Banner keine Anfrage an Google im Netzwerk-Tab. Bei der erweiterten Implementierung ist die Entscheidung samt Begründung festgehalten.",
            en: "If the basic implementation was chosen, the network tab shows no request to Google before any click in the banner. For the advanced implementation, the decision and its reasons are on record.",
        },
    },
    group: "consent",
    id: "consent-google-consent-mode-before-choice",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Vor jeder Auswahl im Banner hat die Seite {count} Anfragen an `{host}` gesendet, deren Parameter `gcs` den Wert {gcs} trägt. Dass der Wert den Speicher als verweigert meldet, beruht auf beobachtetem Verhalten, Google dokumentiert den Aufbau des Werts nicht. Nach den Angaben von Google senden Tags in der erweiterten Implementierung des Einwilligungsmodus dann Pings ohne Cookies, die Angaben wie Zeitstempel, Browserkennung und Referrer enthalten können. Ob das gewollt ist und worauf es sich stützt, kann nur der Betreiber sagen.",
            recommendation: `Entscheiden, ob die Google-Tags vor der Auswahl laufen sollen, und die Entscheidung mit ihrer Begründung festhalten. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Vor der Auswahl senden Google-Tags Pings mit dem Status verweigert",
        },
        en: {
            observation:
                "Before any choice in the banner, the site sent {count} requests to `{host}` whose parameter `gcs` has the value {gcs}. That the value reports storage as denied rests on observed behaviour, as Google does not document the format of the value. According to Google, tags in the advanced implementation of consent mode then send pings without cookies, which can contain details such as a timestamp, the user agent and the referrer. Whether this is intended and what it rests on is for the site owner to say.",
            recommendation: `Decide whether the Google tags should run before the choice, and record the decision with its reasons. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "Before the choice, Google tags send pings with the status denied",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default googleConsentModeBeforeChoice;
