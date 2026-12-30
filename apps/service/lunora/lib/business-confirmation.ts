/**
 * The service is sold to businesses only (§ 14 BGB). Whoever creates an organisation confirms that they do it for their business or
 * self-employed professional activity and as a business, not as a consumer, and names the company or trade name. Both travel in the
 * organisation's `metadata` (`businessConfirmed`, `companyName`); this module is the one place that judges them, and
 * `beforeCreateOrganization` (`lunora/lib/require-business.ts`, wired in `lunora/auth/index.ts`) calls it for every way an organisation is created: the HTTP route, a call on the
 * server and the session-less call with a `userId`. Only creation is gated; existing organisations are not looked at.
 */

export const COMPANY_NAME_MIN = 2;
export const COMPANY_NAME_MAX = 120;

/** What the person sees when the confirmation is missing. */
export const BUSINESS_CONFIRMATION_MESSAGE = "Bitte bestätige, dass du die Organisation für dein Unternehmen oder deine selbstständige berufliche Tätigkeit anlegst und als Unternehmer im Sinne des § 14 BGB handelst.";

/** What the person sees when the company name is missing or out of range. */
export const COMPANY_NAME_MESSAGE = `Bitte gib die Firma oder den Namen deines Unternehmens an (${String(COMPANY_NAME_MIN)} bis ${String(COMPANY_NAME_MAX)} Zeichen).`;

export type BusinessConfirmation = { companyName: string; ok: true } | { code: "BUSINESS_CONFIRMATION_REQUIRED" | "COMPANY_NAME_REQUIRED"; message: string; ok: false };

/** The metadata of an organisation as an object, whether it arrives as one or as the JSON text it may be stored as. */
export const metadataOf = (metadata: unknown): Record<string, unknown> => {
    try {
        const value = typeof metadata === "string" ? (JSON.parse(metadata) as unknown) : metadata;

        return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    } catch {
        return {};
    }
};

/** Judges the metadata of an organisation that is about to be created. The confirmation counts only as the boolean `true`. */
export const checkBusinessConfirmation = (metadata: unknown): BusinessConfirmation => {
    const { businessConfirmed, companyName } = metadataOf(metadata);

    if (businessConfirmed !== true) {
        return { code: "BUSINESS_CONFIRMATION_REQUIRED", message: BUSINESS_CONFIRMATION_MESSAGE, ok: false };
    }

    const name = typeof companyName === "string" ? companyName.trim() : "";

    if (name.length < COMPANY_NAME_MIN || name.length > COMPANY_NAME_MAX) {
        return { code: "COMPANY_NAME_REQUIRED", message: COMPANY_NAME_MESSAGE, ok: false };
    }

    return { companyName: name, ok: true };
};
