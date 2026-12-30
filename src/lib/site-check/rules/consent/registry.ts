import addedWithoutClick from "@/lib/site-check/rules/consent/added-without-click";
import addedWithoutClickAt from "@/lib/site-check/rules/consent/added-without-click-at";
import askedAgainAfterReject from "@/lib/site-check/rules/consent/asked-again-after-reject";
import buttonValues from "@/lib/site-check/rules/consent/button-values";
import choiceChangesNothing from "@/lib/site-check/rules/consent/choice-changes-nothing";
import consentCookieLifetime from "@/lib/site-check/rules/consent/consent-cookie-lifetime";
import fingerprintBeforeChoice from "@/lib/site-check/rules/consent/fingerprint-before-choice";
import frameNotLoaded from "@/lib/site-check/rules/consent/frame-not-loaded";
import googleConsentAfterReject from "@/lib/site-check/rules/consent/google-consent-after-reject";
import googleConsentModeBeforeChoice from "@/lib/site-check/rules/consent/google-consent-before-choice";
import googleConsentDeniedAfterReject from "@/lib/site-check/rules/consent/google-consent-denied-after-reject";
import gpcSignal from "@/lib/site-check/rules/consent/gpc-signal";
import highRiskQuestionCh from "@/lib/site-check/rules/consent/high-risk-question-ch";
import informationAndRefusalCh from "@/lib/site-check/rules/consent/information-and-refusal-ch";
import legalLinksCovered from "@/lib/site-check/rules/consent/legal-links-covered";
import preTickedToggle from "@/lib/site-check/rules/consent/pre-ticked-toggle";
import rejectFirstLayer from "@/lib/site-check/rules/consent/reject-first-layer";
import rejectFirstLayerAt from "@/lib/site-check/rules/consent/reject-first-layer-at";
import rejectLabelAmbiguous from "@/lib/site-check/rules/consent/reject-label-ambiguous";
import servicesVsHosts from "@/lib/site-check/rules/consent/services-vs-hosts";
import storageBeforeChoiceAt from "@/lib/site-check/rules/consent/storage-before-choice-at";
import storageBeforeClick from "@/lib/site-check/rules/consent/storage-before-click";
import tcfConsentAfterReject from "@/lib/site-check/rules/consent/tcf-consent-after-reject";
import tcfConsentBeforeChoice from "@/lib/site-check/rules/consent/tcf-consent-before-choice";
import thirdPartyBeforeChoiceAt from "@/lib/site-check/rules/consent/third-party-before-choice-at";
import thirdPartyBeforeClick from "@/lib/site-check/rules/consent/third-party-before-click";
import withdrawalControl from "@/lib/site-check/rules/consent/withdrawal-control";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule that runs on a consent capture, in the order of plan 003 (C01 to C14), then the rule that says what the capture did not look at, then the three Google Consent Mode rules, then the four Austrian rules (`onlyIn: ["at"]`), then the two Swiss rules (`onlyIn: ["ch"]`). Kept apart from the HTTP registry because the input type differs. */
const consentRules: ReadonlyArray<RuleDefinition<ConsentCapture>> = [
    storageBeforeClick,
    thirdPartyBeforeClick,
    choiceChangesNothing,
    preTickedToggle,
    rejectFirstLayer,
    buttonValues,
    rejectLabelAmbiguous,
    legalLinksCovered,
    withdrawalControl,
    askedAgainAfterReject,
    consentCookieLifetime,
    addedWithoutClick,
    servicesVsHosts,
    gpcSignal,
    frameNotLoaded,
    googleConsentAfterReject,
    googleConsentModeBeforeChoice,
    googleConsentDeniedAfterReject,
    storageBeforeChoiceAt,
    thirdPartyBeforeChoiceAt,
    addedWithoutClickAt,
    rejectFirstLayerAt,
    informationAndRefusalCh,
    highRiskQuestionCh,
    tcfConsentBeforeChoice,
    tcfConsentAfterReject,
    fingerprintBeforeChoice,
];

export default consentRules;

export { CONSENT_RULES_HEADER, CONSENT_RULES_NOTE } from "@/lib/site-check/rules/consent/notice";
