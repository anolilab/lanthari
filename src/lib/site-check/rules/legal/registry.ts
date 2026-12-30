import type { LegalInput } from "@/lib/site-check/legal/input";
import affiliateLabelMissingRule from "@/lib/site-check/rules/legal/affiliate-label-missing";
import aiChatDisclosureQuestionRule from "@/lib/site-check/rules/legal/ai-chat-disclosure-question";
import disputeBodyMissingRule from "@/lib/site-check/rules/legal/dispute-body-missing";
import disputeNoticeFoundRule from "@/lib/site-check/rules/legal/dispute-notice-found";
import disputeNoticeNotFoundRule from "@/lib/site-check/rules/legal/dispute-notice-not-found";
import disputeNoticeUnclearRule from "@/lib/site-check/rules/legal/dispute-notice-unclear";
import environmentClaimQuestionRule from "@/lib/site-check/rules/legal/environment-claim-question";
import formPrivacyNoticeMissingRule from "@/lib/site-check/rules/legal/form-privacy-notice-missing";
import imprintAddressMissingRule from "@/lib/site-check/rules/legal/imprint-address-missing";
import imprintAddressMissingAtRule from "@/lib/site-check/rules/legal/imprint-address-missing-at";
import imprintConditionalAskRule from "@/lib/site-check/rules/legal/imprint-conditional-ask";
import imprintConditionalAskAtRule from "@/lib/site-check/rules/legal/imprint-conditional-ask-at";
import imprintConditionalKeywordsRule from "@/lib/site-check/rules/legal/imprint-conditional-keywords";
import imprintEmailMissingRule from "@/lib/site-check/rules/legal/imprint-email-missing";
import imprintEmailMissingAtRule from "@/lib/site-check/rules/legal/imprint-email-missing-at";
import imprintItemsFoundRule from "@/lib/site-check/rules/legal/imprint-items-found";
import imprintLinkEverywhereRule from "@/lib/site-check/rules/legal/imprint-link-everywhere";
import imprintLinkMissingOnPagesRule from "@/lib/site-check/rules/legal/imprint-link-missing-on-pages";
import imprintLinkNotFoundRule from "@/lib/site-check/rules/legal/imprint-link-not-found";
import imprintLinkNotFoundAtRule from "@/lib/site-check/rules/legal/imprint-link-not-found-at";
import imprintLinkTextRule from "@/lib/site-check/rules/legal/imprint-link-text";
import imprintRegisterMissingRule from "@/lib/site-check/rules/legal/imprint-register-missing";
import imprintRstvReferenceRule from "@/lib/site-check/rules/legal/imprint-rstv-reference";
import imprintRepresentativeMissingRule from "@/lib/site-check/rules/legal/imprint-representative-missing";
import imprintSecondContactMissingRule from "@/lib/site-check/rules/legal/imprint-second-contact-missing";
import imprintTdgMdstvReferenceRule from "@/lib/site-check/rules/legal/imprint-tdg-mdstv-reference";
import imprintTemplateTextRule from "@/lib/site-check/rules/legal/imprint-template-text";
import imprintTmgReferenceRule from "@/lib/site-check/rules/legal/imprint-tmg-reference";
import imprintUnreachableRule from "@/lib/site-check/rules/legal/imprint-unreachable";
import imprintVatIdMalformedRule from "@/lib/site-check/rules/legal/imprint-vat-id-malformed";
import imprintVatIdPlaceholderRule from "@/lib/site-check/rules/legal/imprint-vat-id-placeholder";
import imprintVatIdQuestionRule from "@/lib/site-check/rules/legal/imprint-vat-id-question";
import mediaDisclosureQuestionAtRule from "@/lib/site-check/rules/legal/media-disclosure-question-at";
import newsletterDoubleOptInQuestionRule from "@/lib/site-check/rules/legal/newsletter-double-opt-in-question";
import odrLinkRule from "@/lib/site-check/rules/legal/odr-link";
import privacyAbroadQuestionChRule from "@/lib/site-check/rules/legal/privacy-abroad-question-ch";
import privacyAutomatedDecisionQuestionRule from "@/lib/site-check/rules/legal/privacy-automated-decision-question";
import privacyComplaintMissingRule from "@/lib/site-check/rules/legal/privacy-complaint-missing";
import privacyControllerMissingRule from "@/lib/site-check/rules/legal/privacy-controller-missing";
import privacyControllerMissingChRule from "@/lib/site-check/rules/legal/privacy-controller-missing-ch";
import privacyDpoQuestionRule from "@/lib/site-check/rules/legal/privacy-dpo-question";
import privacyItemsFoundRule from "@/lib/site-check/rules/legal/privacy-items-found";
import privacyLegalBasisMissingRule from "@/lib/site-check/rules/legal/privacy-legal-basis-missing";
import privacyLegitimateInterestMissingRule from "@/lib/site-check/rules/legal/privacy-legitimate-interest-missing";
import privacyLinkMissingOnPagesRule from "@/lib/site-check/rules/legal/privacy-link-missing-on-pages";
import privacyLinkNotFoundRule from "@/lib/site-check/rules/legal/privacy-link-not-found";
import privacyLinkNotFoundChRule from "@/lib/site-check/rules/legal/privacy-link-not-found-ch";
import privacyPurposeMissingChRule from "@/lib/site-check/rules/legal/privacy-purpose-missing-ch";
import privacyShieldReferenceRule from "@/lib/site-check/rules/legal/privacy-shield-reference";
import privacyRecipientsMissingRule from "@/lib/site-check/rules/legal/privacy-recipients-missing";
import privacyRecipientsMissingChRule from "@/lib/site-check/rules/legal/privacy-recipients-missing-ch";
import privacyRequiredDataQuestionRule from "@/lib/site-check/rules/legal/privacy-required-data-question";
import privacyRetentionMissingRule from "@/lib/site-check/rules/legal/privacy-retention-missing";
import privacyRightsIncompleteRule from "@/lib/site-check/rules/legal/privacy-rights-incomplete";
import privacyServiceNotNamedRule from "@/lib/site-check/rules/legal/privacy-service-not-named";
import privacyServiceNotNamedChRule from "@/lib/site-check/rules/legal/privacy-service-not-named-ch";
import privacyServiceNotSeenRule from "@/lib/site-check/rules/legal/privacy-service-not-seen";
import privacyServicePossiblyNotNamedRule from "@/lib/site-check/rules/legal/privacy-service-possibly-not-named";
import privacyServicesMatchRule from "@/lib/site-check/rules/legal/privacy-services-match";
import privacyTemplateTextRule from "@/lib/site-check/rules/legal/privacy-template-text";
import privacyThirdCountryHedgedRule from "@/lib/site-check/rules/legal/privacy-third-country-hedged";
import privacyThirdCountryMissingRule from "@/lib/site-check/rules/legal/privacy-third-country-missing";
import privacyTtdsgReferenceRule from "@/lib/site-check/rules/legal/privacy-ttdsg-reference";
import privacyUnreachableRule from "@/lib/site-check/rules/legal/privacy-unreachable";
import privacyWithdrawalMissingRule from "@/lib/site-check/rules/legal/privacy-withdrawal-missing";
import prizeDrawConditionsMissingRule from "@/lib/site-check/rules/legal/prize-draw-conditions-missing";
import reviewsVerificationQuestionRule from "@/lib/site-check/rules/legal/reviews-verification-question";
import topPositionClaimQuestionRule from "@/lib/site-check/rules/legal/top-position-claim-question";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule of the group `legal-pages`: imprint, privacy policy, consumer arbitration, advertising. The next five are the Austrian imprint rules (`onlyIn: ["at"]`), the last six the Swiss privacy notice rules (`onlyIn: ["ch"]`). */
const legalRules: ReadonlyArray<RuleDefinition<LegalInput>> = [
    imprintLinkNotFoundRule,
    imprintUnreachableRule,
    imprintLinkMissingOnPagesRule,
    imprintLinkEverywhereRule,
    imprintLinkTextRule,
    privacyLinkNotFoundRule,
    privacyUnreachableRule,
    privacyLinkMissingOnPagesRule,
    imprintAddressMissingRule,
    imprintRepresentativeMissingRule,
    imprintEmailMissingRule,
    imprintSecondContactMissingRule,
    imprintRegisterMissingRule,
    imprintVatIdQuestionRule,
    imprintVatIdPlaceholderRule,
    imprintVatIdMalformedRule,
    imprintConditionalKeywordsRule,
    imprintConditionalAskRule,
    imprintTmgReferenceRule,
    imprintRstvReferenceRule,
    imprintTdgMdstvReferenceRule,
    imprintTemplateTextRule,
    imprintItemsFoundRule,
    disputeNoticeNotFoundRule,
    disputeNoticeUnclearRule,
    disputeBodyMissingRule,
    disputeNoticeFoundRule,
    odrLinkRule,
    affiliateLabelMissingRule,
    prizeDrawConditionsMissingRule,
    privacyControllerMissingRule,
    privacyDpoQuestionRule,
    privacyLegalBasisMissingRule,
    privacyLegitimateInterestMissingRule,
    privacyRecipientsMissingRule,
    privacyThirdCountryMissingRule,
    privacyThirdCountryHedgedRule,
    privacyShieldReferenceRule,
    privacyRetentionMissingRule,
    privacyRightsIncompleteRule,
    privacyWithdrawalMissingRule,
    privacyComplaintMissingRule,
    privacyRequiredDataQuestionRule,
    privacyAutomatedDecisionQuestionRule,
    privacyTtdsgReferenceRule,
    privacyTemplateTextRule,
    privacyItemsFoundRule,
    privacyServiceNotNamedRule,
    privacyServicePossiblyNotNamedRule,
    privacyServiceNotSeenRule,
    privacyServicesMatchRule,
    aiChatDisclosureQuestionRule,
    formPrivacyNoticeMissingRule,
    newsletterDoubleOptInQuestionRule,
    reviewsVerificationQuestionRule,
    environmentClaimQuestionRule,
    topPositionClaimQuestionRule,
    imprintLinkNotFoundAtRule,
    imprintAddressMissingAtRule,
    imprintEmailMissingAtRule,
    imprintConditionalAskAtRule,
    mediaDisclosureQuestionAtRule,
    privacyLinkNotFoundChRule,
    privacyControllerMissingChRule,
    privacyPurposeMissingChRule,
    privacyRecipientsMissingChRule,
    privacyServiceNotNamedChRule,
    privacyAbroadQuestionChRule,
];

export default legalRules;
