import { GOOGLE_GCS_BASIS } from "@/lib/site-check/rules/consent/google-basis";
import { googleSignals, isDenying } from "@/lib/site-check/rules/consent/google-signal";
import { requestsOf, STEP } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: after "reject", every request to a Google measurement host that carries a readable `gcs` denies ad and analytics storage. It says nothing about pings without cookies, which the status does not stop. */

const googleConsentDeniedAfterReject: RuleDefinition<ConsentCapture> = {
    basis: [{ ...GOOGLE_GCS_BASIS, kind: "note" }],
    evaluate: (capture) => {
        const signals = (["after-click", "after-reload"] as const).flatMap((phase) => googleSignals(requestsOf(capture, "reject", phase)));

        return signals.length > 0 && signals.every((signal) => isDenying(signal))
            ? [{ severity: "ok", state: "ok", values: { count: signals.length, hosts: new Set(signals.map((signal) => signal.host)).size } }]
            : [];
    },
    group: "consent",
    id: "consent-google-consent-denied-after-reject",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Nach dem Klick auf Ablehnen tragen alle {count} Anfragen an Google, die den Parameter `gcs` führen, den Status verweigert für Analyse- und Werbespeicher, gesendet an {hosts} Hosts. Dass der Wert den Speicher als verweigert meldet, beruht auf beobachtetem Verhalten, Google dokumentiert den Aufbau des Werts nicht. Das sagt nichts darüber, ob Google trotzdem Pings ohne Cookies erhält.",
            recommendation: "Nichts zu tun.",
            title: "Nach dem Ablehnen melden die Google-Tags den Speicher als verweigert",
        },
        en: {
            observation:
                "After clicking reject, all {count} requests to Google that carry the parameter `gcs` show the status denied for analytics and ad storage, sent to {hosts} hosts. That the value reports storage as denied rests on observed behaviour, as Google does not document the format of the value. This says nothing about whether Google still receives pings without cookies.",
            recommendation: "Nothing to do.",
            title: "After rejecting, the Google tags report storage as denied",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: STEP.beforeClick,
};

export default googleConsentDeniedAfterReject;
