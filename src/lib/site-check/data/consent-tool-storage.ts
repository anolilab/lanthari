/**
 * The cookie and storage names that consent tools set to remember a visitor's choice. The consent rules leave them out
 * when they compare what a site stores before and after a choice: a banner that stores the choice has not "changed
 * anything" by doing so.
 *
 * A name ending in `*` matches every name that starts with what comes before it; any other name matches exactly. Names are
 * compared without regard to case. The names are the ones the tools' own documentation gives for the choice they store; they
 * were not re-read for this change. Add a tool's names when the banner list grows. A name that is missing only makes the
 * tool's own cookie count as a cookie the site set, so a rule that reads this list says what it left out.
 */

interface ConsentToolStorage {
    names: ReadonlyArray<string>;
    tool: string;
}

const CONSENT_TOOL_STORAGE: ReadonlyArray<ConsentToolStorage> = [
    { names: ["c15t", "c15t-*", "c15t_*"], tool: "c15t" },
    { names: ["cmplz_*", "cmplz-*", "complianz_*"], tool: "Complianz" },
    { names: ["borlabs-cookie*"], tool: "Borlabs Cookie" },
    { names: ["CookieConsent*"], tool: "Cookiebot" },
    { names: ["OptanonConsent", "OptanonAlertBoxClosed", "OptanonActiveGroups"], tool: "OneTrust" },
    { names: ["usercentrics*", "uc_user_interaction", "uc_settings"], tool: "Usercentrics" },
    { names: ["didomi_token", "didomi_*"], tool: "Didomi" },
    { names: ["cookieyes-consent", "cky-consent", "viewed_cookie_policy"], tool: "CookieYes" },
    { names: ["cookie_notice_accepted"], tool: "Cookie Notice" },
    { names: ["klaro"], tool: "Klaro" },
    { names: ["_iub_cs-*"], tool: "iubenda" },
    { names: ["real_cookie_banner*"], tool: "Real Cookie Banner" },
    { names: ["__cmpconsent*", "__cmpcc*"], tool: "consentmanager" },
    // The consent string of the IAB framework, written by any tool that supports it.
    { names: ["euconsent-v2", "eupubconsent-v2", "addtl_consent"], tool: "IAB TCF" },
];

const WILDCARD = "*";

const matches = (pattern: string, name: string): boolean => {
    const wanted = pattern.toLowerCase();

    return wanted.endsWith(WILDCARD) ? name.startsWith(wanted.slice(0, -1)) : name === wanted;
};

/** The consent tool that stores a cookie or storage entry of this name, or undefined when the name is not one of theirs. */
const consentToolOf = (name: string): string | undefined => {
    const lowered = name.toLowerCase();

    return CONSENT_TOOL_STORAGE.find((entry) => entry.names.some((pattern) => matches(pattern, lowered)))?.tool;
};

const isConsentToolName = (name: string): boolean => consentToolOf(name) !== undefined;

export type { ConsentToolStorage };
export { CONSENT_TOOL_STORAGE, consentToolOf, isConsentToolName };
