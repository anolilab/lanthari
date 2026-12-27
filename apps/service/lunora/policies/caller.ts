/**
 * Who a policy is looking at, read from the verified identity the way the guards of `lunora/authz.ts` read it.
 *
 * A policy cannot use `auth.can()`: the identity of this app carries `orgRole` and `appRole`, never a `roles` claim, so `auth.roles`
 * is empty and `auth.can()` is always false. These helpers call `can(orgRole, action)` from `lib/permissions.ts` instead, so the
 * role matrix stays in one place.
 */
import type { RlsContextIn } from "lunorash/server";

import { apiAllows, can, isClientRole, mcpAllows } from "../lib/permissions.js";
import type { Action } from "../lib/permissions.js";
import { isPlatformAdmin, ROOT_SHARD } from "../lib/platform-admin.js";
import { isShareUser, SHARE_USER_PREFIX } from "../lib/share-token.js";

/** What the policies read off the procedure: the shard the call runs on (`ctx.shardKey`). */
export type PolicyCtx = RlsContextIn & { shardKey: string };

/** The slice of a policy's `auth` these helpers read. */
export interface PolicyAuth {
    readonly identity?: object | null;
    readonly userId: string | null;
}

/** A claim that is a string, empty or not: a scope claim that is present narrows, whatever it holds (`authorise` in `lunora/authz.ts`). */
const rawString = (auth: PolicyAuth, name: string): string | undefined => {
    const value = (auth.identity as Record<string, unknown> | null | undefined)?.[name];

    return typeof value === "string" ? value : undefined;
};

const claim = (auth: PolicyAuth, name: string): string | undefined => {
    const value = (auth.identity as Record<string, unknown> | null | undefined)?.[name];

    return typeof value === "string" && value !== "" ? value : undefined;
};

/** Signed in as a person or a token, not as a share link's pseudo user (which reads one report and nothing else). */
const signedIn = (auth: PolicyAuth): auth is PolicyAuth & { userId: string } => auth.userId !== null && !isShareUser(auth.userId);

/**
 * The platform admin, on the root shard: the test of `requirePlatformAdmin`. A caller with no identity is never one.
 */
export const isAdmin = (auth: PolicyAuth, ctx: { shardKey: string }): boolean =>
    signedIn(auth) && ctx.shardKey === ROOT_SHARD && isPlatformAdmin(claim(auth, "appRole"));

/**
 * The platform admin on any shard: for the global table `saas_organizations`, which every shard reads from D1, so its admin reads
 * (`saas.listOrganizations`, `organizationTotals`) have never been tied to the root shard.
 */
export const isAdminAnywhere = (auth: PolicyAuth): boolean => signedIn(auth) && isPlatformAdmin(claim(auth, "appRole"));

/**
 * The organisation a signed-in person is acting in, for any organisation member who is not a client of an agency, a share link
 * or nobody: the test of `billingReference`. `undefined` when the caller has none.
 */
export const staffOrganization = (auth: PolicyAuth): string | undefined => {
    if (!signedIn(auth) || isClientRole(claim(auth, "orgRole"))) {
        return undefined;
    }

    return claim(auth, "activeOrganizationId");
};

/**
 * The organisation of a caller who may run `action` there: `requireAction`'s test (role matrix, then the scopes of an MCP client or
 * an API key), without its shard check. `undefined` for a client, a share link, an anonymous caller, a role the action does not list
 * and a token whose scopes do not reach it.
 */
export const organizationFor = (auth: PolicyAuth, action: Action): string | undefined => {
    const organizationId = staffOrganization(auth);
    const orgRole = claim(auth, "orgRole");

    if (organizationId === undefined || !can(orgRole, action)) {
        return undefined;
    }

    // As narrow as `authorise`: a scope claim that is present but empty grants nothing.
    const mcpScopes = rawString(auth, "mcpScopes");
    const apiScopes = rawString(auth, "apiScopes");

    if ((mcpScopes !== undefined && !mcpAllows(mcpScopes, action)) || (apiScopes !== undefined && !apiAllows(apiScopes, action))) {
        return undefined;
    }

    return organizationId;
};

/**
 * The per-organisation tables (stage 2) are read on the organisation's own shard, so each helper below also names the shard: the caller's
 * organisation must be the one this call runs on (`ctx.shardKey`), the test every guard of `lunora/authz.ts` makes first.
 */

/** Anyone signed in and acting in the organisation of this shard, whoever they are: staff, a token, a client of the agency or a share link. */
export const actingIn = (auth: PolicyAuth, ctx: { shardKey: string }): boolean => auth.userId !== null && claim(auth, "activeOrganizationId") === ctx.shardKey;

/** A person or a token acting as staff of the organisation of this shard (not a client, not a share link), in whatever role: the test of the kit's `requireOrganization`. */
export const staffIn = (auth: PolicyAuth, ctx: { shardKey: string }): boolean => staffOrganization(auth) === ctx.shardKey;

/** Staff of the organisation of this shard who may run at least one of `actions`: `requireAction`'s test (role matrix, then the scopes of a token). */
export const mayIn = (auth: PolicyAuth, ctx: { shardKey: string }, actions: readonly Action[]): boolean => actions.some((action) => organizationFor(auth, action) === ctx.shardKey);

/** An owner or an admin of the organisation of this shard: the kit's `requireWriter`. */
export const managerIn = (auth: PolicyAuth, ctx: { shardKey: string }): boolean =>
    staffIn(auth, ctx) && (claim(auth, "orgRole")?.split(",").some((role) => role.trim() === "owner" || role.trim() === "admin") ?? false);

/** A client of the agency, by a web session: `requireClient`'s test. A token is never a client, whatever role its person has. */
export const clientIn = (auth: PolicyAuth, ctx: { shardKey: string }): boolean =>
    signedIn(auth) && isClientRole(claim(auth, "orgRole")) && claim(auth, "mcpClient") === undefined && claim(auth, "apiClient") === undefined && claim(auth, "activeOrganizationId") === ctx.shardKey;

/** A share link's pseudo user, inside the organisation of the report it names. */
export const shareIn = (auth: PolicyAuth, ctx: { shardKey: string }): boolean => isShareUser(auth.userId) && claim(auth, "activeOrganizationId") === ctx.shardKey;

/** The id of the one run a share link's pseudo user (`share:<runId>`) may read: the part after the prefix. */
export const sharedRunOf = (auth: PolicyAuth): string => String(auth.userId).slice(SHARE_USER_PREFIX.length);

/**
 * The organisation of anyone signed in and acting in one, a client of an agency included: the test of `saas.me`, which tells a client
 * who they are. A share link's pseudo user has no such organisation here.
 */
export const memberOrganization = (auth: PolicyAuth): string | undefined => (signedIn(auth) ? claim(auth, "activeOrganizationId") : undefined);

/**
 * The tenant `lunora/presence` files the caller's rooms under: the `orgId` claim, and `""` (the app-wide tenant) without one.
 * `undefined` for a client, which `presenceTenant` in `lunora/presence/index.ts` refuses, and for an anonymous caller and a share link's
 * pseudo user, which only this policy refuses (the share link is new: its identity carries no `orgId`, so it used to reach the app-wide tenant).
 */
export const presenceTenantOf = (auth: PolicyAuth): string | undefined => {
    if (!signedIn(auth) || isClientRole(claim(auth, "orgRole"))) {
        return undefined;
    }

    return claim(auth, "orgId") ?? "";
};
