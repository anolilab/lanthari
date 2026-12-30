import type { Basis } from "@/lib/site-check/types";

/** The sources of the Google Consent Mode rules, read on the date below. Neither is a statute: they say what the signal looks like and what Google does with it. */

const READ_ON_GOOGLE = "2026-12-06";

/**
 * What Google says tags do under consent mode. Quoted from the page: "Tags send cookieless pings when cookie consent declined"
 * for the advanced implementation, and that the pings can include "Functional information (such as headers added passively by
 * the browser): Timestamp, User agent (web only), Referrer".
 */
const GOOGLE_CONSENT_MODE_BASIS: Basis = {
    kind: "guidance",
    readOn: READ_ON_GOOGLE,
    reference: "Google Analytics Help, consent mode overview (advanced and basic implementation, cookieless pings)",
    referenceDe: "Google Analytics-Hilfe, Übersicht zum Einwilligungsmodus (erweiterte und einfache Implementierung, Pings ohne Cookies)",
    url: "https://support.google.com/analytics/answer/9976101",
};

/**
 * What Google documents about the `gcs` parameter. The Tag Platform page "Consent mode overview", section "Consent mode HTTP
 * parameters", says that consent mode parameters "are translated into HTTP request parameters such as `dma`, `gcd`, and `gcs`"
 * and that "The `gcs` parameter is used to transmit the `ad_storage` and `analytics_storage` parameters". It gives no format
 * for the value and does not say what a digit means. The consent debugging guide does not mention `gcs` or `gcd` either.
 */
const GOOGLE_GCS_BASIS: Basis = {
    kind: "guidance",
    readOn: READ_ON_GOOGLE,
    reference:
        'Google Tag Platform, consent mode overview, section "Consent mode HTTP parameters" (gcs carries ad_storage and analytics_storage; the format of the value is not documented there)',
    referenceDe:
        'Google Tag Platform, Übersicht zum Einwilligungsmodus, Abschnitt "Consent mode HTTP parameters" (gcs überträgt ad_storage und analytics_storage, der Aufbau des Werts steht dort nicht)',
    url: "https://developers.google.com/tag-platform/security/concepts/consent-mode",
};

/**
 * The only place where Google shows values of `gcs`: the Tag Manager server-side transformations guide uses `{{gcs}}` equal to
 * `G100` or `G110` as the condition for a user who denies `analytics_storage`. That fits the reading `G1` + ad storage +
 * analytics storage, but Google does not spell the format out, so the reading of the other digits comes from observed behaviour.
 */
const GOOGLE_GCS_VALUES_BASIS: Basis = {
    kind: "note",
    readOn: READ_ON_GOOGLE,
    reference: "Google Tag Manager server-side, transformations guide (gcs equal to G100 or G110 as the condition for denied analytics_storage)",
    referenceDe: "Google Tag Manager Server-side, Anleitung zu Transformationen (gcs gleich G100 oder G110 als Bedingung für verweigertes analytics_storage)",
    url: "https://developers.google.com/tag-platform/tag-manager/server-side/transformations",
};

export { GOOGLE_CONSENT_MODE_BASIS, GOOGLE_GCS_BASIS, GOOGLE_GCS_VALUES_BASIS, READ_ON_GOOGLE };
