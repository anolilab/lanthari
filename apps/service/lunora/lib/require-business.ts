/**
 * The organization plugin's two hooks that make the business gate, wired in `lunora/auth/index.ts`; the unit tests wire the same functions
 * into a real organization plugin. Kept apart from `business-confirmation.ts` so the shard function that stores the acceptance does not
 * pull better-auth in.
 */
import { APIError } from "better-auth/api";

import { checkBusinessConfirmation } from "./business-confirmation.js";

export const requireBusinessConfirmation = async ({ organization }: { organization: { metadata?: unknown } }): Promise<void> => {
    const confirmation = checkBusinessConfirmation(organization.metadata);

    if (!confirmation.ok) {
        throw new APIError("BAD_REQUEST", { code: confirmation.code, message: confirmation.message });
    }
};

/** What the acceptance hook needs from outside: the writer of the acceptance row, and the undo of a creation that could not be recorded. */
export interface AcceptanceDeps {
    /** Stores the acceptance on the organisation's shard. */
    record: (acceptance: { companyName: string; organizationId: string; userId: string }) => Promise<void>;
    /** Removes the organisation again. A failure of the undo is logged by the caller and never replaces the error that caused it. */
    undo: (organizationId: string) => Promise<void>;
}

/**
 * The `afterCreateOrganization` hook that stores the acceptance. It is not best-effort: when the row cannot be written the creation
 * fails and the organisation better-auth has made by then is removed again, because an organisation without the record would be one the
 * gate never saw. The company name is read from the organisation's metadata, which the `before` hook has checked.
 */
export const recordAcceptance =
    ({ record, undo }: AcceptanceDeps) =>
    async ({ organization, user }: { organization: { id: string; metadata?: unknown }; user: { id: string } }): Promise<void> => {
        const confirmation = checkBusinessConfirmation(organization.metadata);

        try {
            if (!confirmation.ok) {
                throw new APIError("BAD_REQUEST", { code: confirmation.code, message: confirmation.message });
            }

            await record({ companyName: confirmation.companyName, organizationId: organization.id, userId: user.id });
        } catch (error) {
            await undo(organization.id);

            throw error instanceof APIError ? error : new APIError("INTERNAL_SERVER_ERROR", { code: "TERMS_ACCEPTANCE_FAILED", message: "Die Organisation konnte nicht angelegt werden. Versuche es noch einmal." });
        }
    };
