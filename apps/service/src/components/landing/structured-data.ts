import type { I18n } from "@lingui/core";

import { PLANS } from "../../../lunora/plans";
import { SERVICE_NAME } from "~/brand";

import { faqJsonLd } from "./faq-data";
import { jsonLdScript } from "~/lib/seo";

/** The product and the plans one can get as structured data, read from the plan catalog so a price change reaches search results too. A plan that is not on sale is no offer. */
const softwareJsonLd = (description: string, language: string, paidPlansOnSale: boolean): Record<string, unknown> => ({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    applicationCategory: "BusinessApplication",
    description,
    inLanguage: language,
    name: SERVICE_NAME,
    offers: PLANS.filter((plan) => paidPlansOnSale || plan.priceMinor === 0).map((plan) => ({ "@type": "Offer", name: plan.name, price: String(plan.priceMinor / 100), priceCurrency: plan.currency })),
    operatingSystem: "Web",
});

/** The landing page's `<script type="application/ld+json">` entries, in the visitor's language. */
export const landingStructuredData = (i18n: I18n, description: string, paidPlansOnSale: boolean): Array<{ children: string; type: string }> =>
    [softwareJsonLd(description, i18n.locale, paidPlansOnSale), faqJsonLd(i18n, paidPlansOnSale)].map(jsonLdScript);
