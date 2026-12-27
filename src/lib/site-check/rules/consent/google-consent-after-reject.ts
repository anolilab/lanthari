import { truncateQuote } from "@/lib/site-check/message";
import { GOOGLE_CONSENT_MODE_BASIS, GOOGLE_GCS_BASIS, GOOGLE_GCS_VALUES_BASIS } from "@/lib/site-check/rules/consent/google-basis";
import { googleSignals, isGranting } from "@/lib/site-check/rules/consent/google-signal";
import { guarded, requestsOf, STEP, tdddg } from "@/lib/site-check/rules/consent/shared";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * After the visitor chose "reject" (the click and the reload that follows it), the last `gcs` a request to a Google
 * measurement host carried still grants ad or analytics storage. One result per host. Only the last signal of a host
 * counts, in the order of the capture: a request sent in the instant before the click took effect carries the old default
 * and is followed by the update, so it is not the state the visitor was left in.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const signals = (["after-click", "after-reload"] as const).flatMap((phase) => googleSignals(requestsOf(capture, "reject", phase)));
    const hosts = [...new Set(signals.map((signal) => signal.host))];

    return hosts.flatMap((host): RuleResult[] => {
        const ofHost = signals.filter((signal) => signal.host === host);
        const last = ofHost.at(-1);

        return last !== undefined && isGranting(last)
            ? [
                  {
                      state: "found",
                      values: { count: ofHost.filter((signal) => isGranting(signal)).length, gcs: truncateQuote(last.gcs), host: truncateQuote(host) },
                  },
              ]
            : [];
    });
};

const googleConsentAfterReject: RuleDefinition<ConsentCapture> = {
    basis: [tdddg("§ 25 Abs. 1"), GOOGLE_GCS_BASIS, GOOGLE_GCS_VALUES_BASIS, GOOGLE_CONSENT_MODE_BASIS],
    evaluate: guarded({ banner: true, phases: [["reject", "after-click"]], states: ["reject"] }, evaluate),
    fix: {
        change: {
            de: "Im Consent-Skript den Standardwert von `ad_storage` und `analytics_storage` auf `denied` setzen und erst nach der Zustimmung mit einem `update` auf `granted` ändern. Prüfen, dass der Button zum Ablehnen keinen `update` auf `granted` auslöst und dass ein gespeichertes Ablehnen beim nächsten Laden als `denied` an die Google-Tags geht. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the consent script, set the default of `ad_storage` and `analytics_storage` to `denied` and change it to `granted` with an `update` only after consent is given. Check that the reject button triggers no `update` to `granted` and that a stored refusal reaches the Google tags as `denied` on the next load. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: "gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied' });",
                language: "javascript",
                note: {
                    de: "Muss vor allen Google-Tags laufen. Nur der Klick auf Zustimmen ruft danach `gtag('consent', 'update', …)` auf.",
                    en: "Must run before any Google tag. Only the click on accept then calls `gtag('consent', 'update', …)`.",
                },
            },
        ],
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Nach dem Klick auf Ablehnen tragen die Anfragen an Google im Netzwerk-Tab den Parameter `gcs` mit dem Wert `G100`, auch nach dem Neuladen der Seite.",
            en: "After clicking reject, the requests to Google in the network tab carry the parameter `gcs` with the value `G100`, also after reloading the page.",
        },
    },
    group: "consent",
    id: "consent-google-consent-after-reject",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Nach dem Klick auf Ablehnen und dem Neuladen trug die letzte Anfrage der Seite an `{host}` im Parameter `gcs` den Wert {gcs}, insgesamt waren es {count} Anfragen mit erlaubtem Speicher. Google dokumentiert, dass `gcs` die Angaben zu `ad_storage` und `analytics_storage` überträgt, nicht aber den Aufbau des Werts. Dass eine 1 an der Stelle für Analyse- oder Werbespeicher diesen Speicher als erlaubt meldet, beruht auf beobachtetem Verhalten und nicht auf der Dokumentation von Google.",
            recommendation: `Prüfen, ob die Ablehnung im Banner an die Google-Tags weitergegeben wird, also ob der Standardwert \`denied\` ist und nur die Zustimmung ihn ändert. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Nach dem Ablehnen melden die Google-Tags den Speicher als erlaubt",
        },
        en: {
            observation:
                "After clicking reject and reloading, the last request of the site to `{host}` carried the value {gcs} in the parameter `gcs`, and {count} requests in all reported storage as allowed. Google documents that `gcs` carries the settings for `ad_storage` and `analytics_storage`, but not the format of the value. That a 1 in the position for analytics or ad storage tells Google that this storage is allowed rests on observed behaviour, not on Google's documentation.",
            recommendation: `Check whether the refusal in the banner reaches the Google tags, that is whether the default is \`denied\` and only consent changes it. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "After rejecting, the Google tags report storage as allowed",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.beforeClick,
};

export default googleConsentAfterReject;
