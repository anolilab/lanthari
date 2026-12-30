/** The names of cookies and storage entries that can hold a consent string (IAB TCF and GPP). One policy for the page collector and the browser cookie jar. */
const CONSENT_SIGNAL_PATTERN = "euconsent|eupubconsent|__gpp|gpp|tcf";
const CONSENT_SIGNAL_NAME = new RegExp(CONSENT_SIGNAL_PATTERN, "i");

const isConsentSignalName = (name: string): boolean => CONSENT_SIGNAL_NAME.test(name);

export { CONSENT_SIGNAL_NAME, CONSENT_SIGNAL_PATTERN, isConsentSignalName };
