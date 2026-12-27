/**
 * The caps on a client's contacts (decision 5 of plan 034), as a plain function so a test can call it: by default at most
 * `MAX_CONTACTS_PER_CLIENT` per client and `MAX_CONTACTS_PER_ORGANIZATION` per organisation, which a platform admin can change per
 * organisation (`effectiveCaps`). A pending invitation counts like an accepted contact, so invitations cannot be sent past the cap and
 * accepted later.
 */
import { MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION, MAX_CONTACTS_PER_CLIENT, MAX_CONTACTS_PER_ORGANIZATION } from "./permissions.js";

/** The rows the count reads. */
export interface ClientHolds {
    /** Who is a contact of which client. */
    contacts: ReadonlyArray<{ clientId: string; userId: string }>;
    invites: ReadonlyArray<{ clientIds: ReadonlyArray<string>; email: string; expiresAt: number }>;
}

export type CapsProblem = "client" | "organization";

export interface ContactCaps {
    perClient: number;
    perOrganization: number;
}

/** What an organisation's settings row says about the caps: absent or `null` is the default. */
export interface StoredCaps {
    contactCapPerClient?: number | null;
    contactCapPerOrganization?: number | null;
}

const within = (value: number | null | undefined, fallback: number, ceiling: number): number =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 ? Math.min(value, ceiling) : fallback;

/** The caps an organisation is held to: its own where set, the defaults elsewhere, and never above the ceilings the reads are sized for. */
export const effectiveCaps = (row?: StoredCaps | null): ContactCaps => ({
    perClient: within(row?.contactCapPerClient, MAX_CONTACTS_PER_CLIENT, MAX_CONTACT_CAP_PER_CLIENT),
    perOrganization: within(row?.contactCapPerOrganization, MAX_CONTACTS_PER_ORGANIZATION, MAX_CONTACT_CAP_PER_ORGANIZATION),
});

/**
 * How many contacts count against the caps: in `clientId` and in the whole organisation. An invitation to `exceptEmail` (the address
 * being invited again, whose hold is renewed) and `exceptUserId` (a person who is already counted, who gets one more client) are left
 * out, so neither is counted twice.
 */
export const contactCounts = (input: { clientId: string; exceptEmail?: string; exceptUserId?: string; holds: ClientHolds; now: number }): { inClient: number; inOrganization: number } => {
    const invites = input.holds.invites.filter((invite) => invite.expiresAt > input.now && invite.email !== input.exceptEmail);
    const contacts = input.holds.contacts.filter((row) => row.userId !== input.exceptUserId);
    const inClient = new Set(contacts.filter((row) => row.clientId === input.clientId).map((row) => row.userId)).size + invites.filter((invite) => invite.clientIds.includes(input.clientId)).length;
    const inOrganization = new Set(contacts.map((row) => row.userId)).size + new Set(invites.map((invite) => invite.email)).size;

    return { inClient, inOrganization };
};

/** What would be over a cap if one more contact were invited to `clientId`. */
export const capsProblem = (input: { caps: ContactCaps; clientId: string; exceptEmail?: string; exceptUserId?: string; holds: ClientHolds; now: number }): CapsProblem | undefined => {
    const { inClient, inOrganization } = contactCounts(input);

    if (inClient + 1 > input.caps.perClient) {
        return "client";
    }

    return inOrganization + 1 > input.caps.perOrganization ? "organization" : undefined;
};
