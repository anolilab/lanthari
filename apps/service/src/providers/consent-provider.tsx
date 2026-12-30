import { translations as de } from "@c15t/translations/de";
import { translations as en } from "@c15t/translations/en";
import { useLingui } from "@lingui/react";
import type { PolicyRule } from "c15t/react";
import { ConsentProvider, offline, useSetLanguage } from "c15t/react";
import type { ReactNode } from "react";
import { useEffect } from "react";

import { DEFAULT_LOCALE } from "~/lib/intl/locales";

// The browser is the only store (offline mode), so the rules ship in the bundle. One opt-in rule for every visitor:
// nothing but the necessary category runs before an answer, whatever the country. Change `copyRevision` when the measurement covers something new:
// an earlier answer was given to the earlier text, so every visitor is asked again.
const policyRules: PolicyRule[] = [{ copyRevision: "2026-12-27", id: "default-opt-in", match: { isDefault: true }, model: "opt-in", prompt: "choice" }];

const consentMode = offline({ policyRules });

// The library's own banner text promises personalised content, which the service does not have. These two texts say what the one optional category does;
// the privacy page holds the details. The rest of each language stays the library's.
const messages = {
    de: {
        ...de,
        consentTypes: {
            ...de.consentTypes,
            measurement: {
                ...de.consentTypes.measurement,
                description: "Misst, welche Seiten aufgerufen werden, über welche Website oder welchen Link Besucher kommen, wie schnell sie laden und reagieren, ob Browser-Fehler auftreten und welche Schritte in der Anwendung ausgeführt werden. Anbieter: PostHog, Inc. (USA); die Daten gehen an einen Endpunkt in der EU.",
            },
        },
        cookieBanner: {
            ...de.cookieBanner,
            description:
                "Wir möchten messen, welche Seiten aufgerufen werden, woher Besucher kommen, wie schnell sie laden und ob Fehler im Browser auftreten, um den Dienst zu verbessern. Dafür setzen wir PostHog ein, erst nach Deiner Zustimmung. Notwendige Speicherungen brauchen keine Zustimmung. Einzelheiten stehen in der Datenschutzerklärung.",
        },
    },
    en: {
        ...en,
        consentTypes: {
            ...en.consentTypes,
            measurement: {
                ...en.consentTypes.measurement,
                description: "Measures which pages are viewed, which website or link visitors come from, how fast they load and respond, whether browser errors occur and which steps are taken in the app. Provider: PostHog, Inc. (USA); the data goes to an endpoint in the EU.",
            },
        },
        cookieBanner: {
            ...en.cookieBanner,
            description:
                "We would like to measure which pages are viewed, where visitors come from, how fast they load and whether errors occur in the browser, to improve the service. We use PostHog for this, only after your consent. Strictly necessary storage needs no consent. The privacy policy has the details.",
        },
    },
};

// The provider reads its language once on mount, so a switch of the site language is pushed in here.
const LanguageSync = ({ locale }: { locale: string }): null => {
    const setLanguage = useSetLanguage();

    useEffect(() => {
        setLanguage(locale);
    }, [locale, setLanguage]);

    return null;
};

/** The consent banner's state for the whole app, in the site's language rather than the browser's. */
export const ConsentManagerProvider = ({ children }: { children: ReactNode }): ReactNode => {
    // useLingui re-renders on a language switch, so the banner follows the site after mount too.
    const { i18n } = useLingui();
    const locale = i18n.locale || DEFAULT_LOCALE;

    return (
        <ConsentProvider
            options={{
                // The labels of the buttons in the banner and the dialog: the mono face in capitals. Their rows wrap, so a long label (the dialog's three buttons are wider
                // than its card in German) drops to the next line instead of leaving the card. Both classes are in `styles/globals.css`.
                components: {
                    banner: { actionGroup: { className: "lanthari-consent-row" }, footer: { className: "lanthari-consent-row" } },
                    button: { primary: { className: "lanthari-consent-button" }, secondary: { className: "lanthari-consent-button" } },
                    manager: { actionGroup: { className: "lanthari-consent-row" }, footer: { className: "lanthari-consent-row" } },
                },
                consentCategories: ["measurement", "necessary"],
                i18n: { detectBrowserLanguage: false, locale, messages },
                mode: consentMode,
            }}
        >
            <LanguageSync locale={locale} />
            {children}
        </ConsentProvider>
    );
};
