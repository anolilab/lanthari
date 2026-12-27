/**
 * What Google Search Central documents as required and recommended properties of the structured data types the check
 * knows, each with the page it was read from and the day it was read.
 *
 * The `recommended` lists are a selection of what the pages name, kept for a later step; the check does not report them.
 * A `required` entry is a property, or alternatives written `a|b.c` of which one must be present (`b.c` is the property `c`
 * of the value of `b`). Only required properties are reported.
 *
 * Left out: FAQPage (Google removed its documentation on 2026-06-15 and the rich result no longer appears), and a free-standing
 * Offer (Google documents Offer only inside a Product). Merchant listing rules are not applied: only the product snippet page
 * was read.
 */

type RequirementScope = "any" | "in-product" | "start-page";

interface TypeRequirement {
    /**
     * Where the markup is judged: anywhere, only as a value of a Product's `offers` (Google documents Offer only there), or on the
     * start page only (Google asks for the site name on the home page).
     */
    scope: RequirementScope;
    /** The type, and the subtypes Google accepts for it. */
    types: string[];
    readOn: string;
    recommended: string[];
    required: string[];
    /** What a missing required property costs: Product and Offer lose their rich result, the rest is lower. */
    severity: "low" | "medium";
    source: string;
}

/** The types of the local business subtypes the check accepts for `LocalBusiness` (Google: use the most specific one). */
const LOCAL_BUSINESS_TYPES: ReadonlyArray<string> = [
    "AccountingService",
    "AutomotiveBusiness",
    "Dentist",
    "FoodEstablishment",
    "HealthAndBeautyBusiness",
    "HomeAndConstructionBusiness",
    "LegalService",
    "LocalBusiness",
    "MedicalBusiness",
    "Notary",
    "ProfessionalService",
    "RealEstateAgent",
    "Restaurant",
    "Store",
];

const READ_ON = "2026-12-06";
const BASE = "https://developers.google.com/search/docs/appearance/structured-data";

const TYPE_REQUIREMENTS: ReadonlyArray<TypeRequirement> = [
    {
        readOn: READ_ON,
        recommended: ["aggregateRating", "offers", "review"],
        required: ["name", "review|aggregateRating|offers"],
        scope: "any",
        severity: "medium",
        source: `${BASE}/product-snippet`,
        types: ["Product"],
    },
    {
        readOn: READ_ON,
        recommended: ["availability", "priceCurrency", "priceValidUntil"],
        required: ["price|priceSpecification.price"],
        scope: "in-product",
        severity: "medium",
        source: `${BASE}/product-snippet`,
        types: ["Offer"],
    },
    {
        readOn: READ_ON,
        recommended: ["highPrice", "offerCount"],
        required: ["lowPrice", "priceCurrency"],
        scope: "in-product",
        severity: "medium",
        source: `${BASE}/product-snippet`,
        types: ["AggregateOffer"],
    },
    {
        readOn: READ_ON,
        recommended: ["alternateName", "contactPoint", "description", "email", "legalName", "logo", "sameAs", "telephone", "url"],
        required: [],
        scope: "any",
        severity: "low",
        source: `${BASE}/organization`,
        types: ["Organization"],
    },
    {
        readOn: READ_ON,
        recommended: ["geo", "openingHoursSpecification", "priceRange", "telephone", "url"],
        required: ["name", "address"],
        scope: "any",
        severity: "low",
        source: `${BASE}/local-business`,
        types: [...LOCAL_BUSINESS_TYPES],
    },
    {
        readOn: READ_ON,
        recommended: ["author", "dateModified", "datePublished", "headline", "image"],
        required: [],
        scope: "any",
        severity: "low",
        source: `${BASE}/article`,
        types: ["Article", "BlogPosting", "NewsArticle"],
    },
    {
        readOn: READ_ON,
        recommended: [],
        // Each ListItem needs position, name (unless its item has one) and item (except the last); the list needs two items.
        required: ["itemListElement"],
        scope: "any",
        severity: "low",
        source: `${BASE}/breadcrumb`,
        types: ["BreadcrumbList"],
    },
    {
        readOn: READ_ON,
        recommended: ["alternateName"],
        required: ["name", "url"],
        scope: "start-page",
        severity: "low",
        source: "https://developers.google.com/search/docs/appearance/site-names",
        types: ["WebSite"],
    },
];

export type { RequirementScope, TypeRequirement };
export { LOCAL_BUSINESS_TYPES, TYPE_REQUIREMENTS };
