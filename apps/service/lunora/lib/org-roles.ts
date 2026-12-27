/**
 * The five organisation roles as better-auth access-control objects, free of the Worker so the tests can
 * ask them what each role may do. `lunora/auth/index.ts` hands them to `organization()`.
 *
 * owner, admin and member are better-auth's own; `viewer` and `client` hold no organisation permission at all. What each
 * role may do with sites and runs is `lunora/authz.ts`; this decides which role strings may be stored on a
 * member and invited, and who may invite, change and remove members (better-auth checks it server-side).
 */
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";

/** What the api-key plugin asks of a person who makes, lists or revokes an organisation's key; only owners and admins hold it. */
const API_KEY_STATEMENT = ["create", "delete", "read", "update"] as const;

export const organizationAccess = createAccessControl({ ...defaultStatements, apiKey: API_KEY_STATEMENT });

export const organizationRoles = {
    admin: organizationAccess.newRole({ ...adminAc.statements, apiKey: [...API_KEY_STATEMENT] }),
    member: organizationAccess.newRole(memberAc.statements),
    owner: organizationAccess.newRole({ ...ownerAc.statements, apiKey: [...API_KEY_STATEMENT] }),
    viewer: organizationAccess.newRole({}),
    /** A client of an agency (`lib/permissions.ts`): no organisation permission either; the websites it sees follow from the clients it is a contact of (`client_contacts`). */
    client: organizationAccess.newRole({}),
};
