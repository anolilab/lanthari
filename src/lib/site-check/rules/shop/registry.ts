import ageCheckQuestion from "@/lib/site-check/rules/shop/age-check-question";
import batteryInformationQuestion from "@/lib/site-check/rules/shop/battery-information-question";
import cancellationButtonLabelQuestion from "@/lib/site-check/rules/shop/cancellation-button-label-question";
import cancellationButtonMissing from "@/lib/site-check/rules/shop/cancellation-button-missing";
import cancellationConfirmQuestion from "@/lib/site-check/rules/shop/cancellation-confirm-question";
import checkoutDeliveryMissing from "@/lib/site-check/rules/shop/checkout-delivery-missing";
import checkoutPaymentMissing from "@/lib/site-check/rules/shop/checkout-payment-missing";
import deliveryTimeMissing from "@/lib/site-check/rules/shop/delivery-time-missing";
import energyLabelQuestion from "@/lib/site-check/rules/shop/energy-label-question";
import lowestPriceMissing from "@/lib/site-check/rules/shop/lowest-price-missing";
import netPriceShown from "@/lib/site-check/rules/shop/net-price-shown";
import orderButtonLabelQuestion from "@/lib/site-check/rules/shop/order-button-label-question";
import orderButtonVague from "@/lib/site-check/rules/shop/order-button-vague";
import packagingRegisterQuestion from "@/lib/site-check/rules/shop/packaging-register-question";
import priceMissingAtProduct from "@/lib/site-check/rules/shop/price-missing-at-product";
import productSafetyQuestion from "@/lib/site-check/rules/shop/product-safety-question";
import returnCostQuestion from "@/lib/site-check/rules/shop/return-cost-question";
import shippingNoticeMissing from "@/lib/site-check/rules/shop/shipping-notice-missing";
import subscriptionQuestion from "@/lib/site-check/rules/shop/subscription-question";
import termsQuestion from "@/lib/site-check/rules/shop/terms-question";
import textileFibreQuestion from "@/lib/site-check/rules/shop/textile-fibre-question";
import unitPriceQuestion from "@/lib/site-check/rules/shop/unit-price-question";
import vatNoticeMissing from "@/lib/site-check/rules/shop/vat-notice-missing";
import identityContactCh from "@/lib/site-check/rules/shop/identity-contact-ch";
import weeeNumberMissing from "@/lib/site-check/rules/shop/weee-number-missing";
import withdrawalConfirmQuestion from "@/lib/site-check/rules/shop/withdrawal-confirm-question";
import withdrawalFormMissing from "@/lib/site-check/rules/shop/withdrawal-form-missing";
import withdrawalFunctionLabelQuestion from "@/lib/site-check/rules/shop/withdrawal-function-label-question";
import withdrawalFunctionMissing from "@/lib/site-check/rules/shop/withdrawal-function-missing";
import withdrawalPageMissing from "@/lib/site-check/rules/shop/withdrawal-page-missing";
import withdrawalPeriodMissing from "@/lib/site-check/rules/shop/withdrawal-period-missing";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule that runs on a shop scan (plan 006). Kept apart from the HTTP registry because the input type differs. */
const shopRules: ReadonlyArray<RuleDefinition<ShopScan>> = [
    withdrawalPageMissing,
    withdrawalPeriodMissing,
    withdrawalFormMissing,
    returnCostQuestion,
    withdrawalFunctionMissing,
    withdrawalFunctionLabelQuestion,
    subscriptionQuestion,
    cancellationButtonMissing,
    cancellationButtonLabelQuestion,
    vatNoticeMissing,
    shippingNoticeMissing,
    priceMissingAtProduct,
    netPriceShown,
    unitPriceQuestion,
    lowestPriceMissing,
    deliveryTimeMissing,
    termsQuestion,
    orderButtonVague,
    orderButtonLabelQuestion,
    checkoutPaymentMissing,
    checkoutDeliveryMissing,
    withdrawalConfirmQuestion,
    cancellationConfirmQuestion,
    weeeNumberMissing,
    packagingRegisterQuestion,
    ageCheckQuestion,
    productSafetyQuestion,
    energyLabelQuestion,
    textileFibreQuestion,
    batteryInformationQuestion,
    identityContactCh,
];

export default shopRules;
