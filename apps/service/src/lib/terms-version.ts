/**
 * The version of the terms of use (`/terms`, with the scanning terms) in force. Stored with every acceptance
 * (`lunora/terms-acceptance.ts`), so a later change of the terms can tell who accepted which text.
 * A new version needs an entry in `terms-changes.ts`: the owners of existing organisations are asked to agree to it when they open the app.
 * It is the date the version takes effect, as `YYYY-MM-DD`.
 */
export const TERMS_VERSION = "2026-12-28";
