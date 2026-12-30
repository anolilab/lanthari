/**
 * Who may call what inside an organisation.
 *
 * One table, `PERMISSIONS`: the roles that may run each action. Every function
 * that reads or changes an organisation's data names an action here and goes
 * through `requireAction`; `tests/authz.test.ts` fails when a function exports
 * without a row, and `docs/authz-matrix.md` is generated from this table.
 *
 * Roles come from better-auth's `member` row (`orgRole` claim), possibly
 * comma-joined. An unknown role grants nothing.
 */
import { LunoraError } from "@lunora/errors";

import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import type { Action } from "./lib/permissions.js";
import { orgPlan } from "./lib/org-plan.js";
import { requireRoot } from "./lib/platform-admin.js";
import { isShareUser } from "./lib/share-token.js";
import { apiAllows, can, isClientRole, mcpAllows } from "./lib/permissions.js";

export type { Action, Role } from "./lib/permissions.js";
export { can, PERMISSIONS, ROLES, rolesOf } from "./lib/permissions.js";

export interface Caller {
    organizationId: string;
    orgRole: string | undefined;
    userId: string;
}

const claim = (identity: Record<string, unknown>, name: string): string | undefined => {
    const value = identity[name];

    return typeof value === "string" && value !== "" ? value : undefined;
};

/** Where a write came from, for the activity feed: the web app, an MCP client (`oauth:<client>` or `token:<key>`) or an API key (`key:<id>`). */
export const viaOf = async (ctx: Pick<MutationCtx | QueryCtx, "auth">): Promise<{ client?: string; via: "api" | "mcp" | "web" }> => {
    const identity = (await ctx.auth.getIdentity()) ?? {};
    const apiClient = claim(identity, "apiClient");

    if (apiClient !== undefined) {
        return { client: apiClient, via: "api" };
    }

    const client = claim(identity, "mcpClient");

    return client === undefined ? { via: "web" } : { client, via: "mcp" };
};

/** The verified caller of `action`, once `onShard` has accepted the shard the call runs on. */
const authorise = async (ctx: Pick<MutationCtx | QueryCtx, "auth" | "shardKey">, action: Action, onShard: (organizationId: string) => void): Promise<Caller> => {
    const { userId } = ctx.auth;

    if (!userId || isShareUser(userId)) {
        throw new LunoraError("UNAUTHORIZED", "not signed in");
    }

    const identity: Record<string, unknown> = (await ctx.auth.getIdentity()) ?? {};
    const organizationId = claim(identity, "activeOrganizationId");
    const orgRole = claim(identity, "orgRole");

    if (organizationId === undefined) {
        throw new LunoraError("UNPROCESSABLE", "no active organization: create or switch to one first");
    }

    onShard(organizationId);

    // A client reaches no action of the matrix: its calls are the few of `CLIENT_PROCEDURES`, through `requireClient`.
    if (isClientRole(orgRole) || !can(orgRole, action)) {
        throw new LunoraError("FORBIDDEN", `your role may not do this (${action})`);
    }

    // An MCP client reaches only what plan 012 allows it, and writes only with the write scope (`lib/permissions.ts`).
    const mcpScopes = identity["mcpScopes"];

    if (typeof mcpScopes === "string" && !mcpAllows(mcpScopes, action)) {
        throw new LunoraError("FORBIDDEN", `this client may not do this (${action})`);
    }

    // An API key reaches only what the HTTP API allows it, and starts a check only with the run scope (`lib/permissions.ts`).
    const apiScopes = identity["apiScopes"];

    if (typeof apiScopes === "string" && !apiAllows(apiScopes, action)) {
        throw new LunoraError("FORBIDDEN", `this key may not do this (${action})`);
    }

    return { organizationId, orgRole, userId };
};

/**
 * The verified caller on THEIR organisation's shard, who may perform `action`.
 * `UNAUTHORIZED` with no session, `UNPROCESSABLE` with no organisation,
 * `FORBIDDEN` on another shard or with a role the action does not list.
 */
export const requireAction = (ctx: Pick<MutationCtx | QueryCtx, "auth" | "shardKey">, action: Action): Promise<Caller> =>
    authorise(ctx, action, (organizationId) => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "call this on the active organization's shard ({ shardKey: organizationId })");
        }
    });

/**
 * The same, on the root shard: billing, trial and referral data live there, and the caller's organisation still comes from the
 * verified claim.
 */
export const requireRootAction = (ctx: Pick<MutationCtx | QueryCtx, "auth" | "shardKey">, action: Action): Promise<Caller> =>
    authorise(ctx, action, () => {
        requireRoot(ctx);
    });

/**
 * Refuses a client, for the procedures that do not go through `requireAction` (the dashboard feed, presence, billing): they
 * take the role from the identity themselves, and a client is not one of the people they were written for.
 */
export const refuseClient = (orgRole: string | undefined): void => {
    if (isClientRole(orgRole)) {
        throw new LunoraError("FORBIDDEN", "not available to a client");
    }
};

/**
 * The verified caller of a client procedure (`CLIENT_PROCEDURES` in `lib/permissions.ts`): signed in, on the shard of their
 * active organisation, with the client role, by a web session. An MCP client or an API key is never a client, whatever role
 * its person has, and a person who is staff of the organisation is not served by the client view.
 */
export const requireClient = async (ctx: Pick<MutationCtx | QueryCtx, "auth" | "shardKey">): Promise<{ organizationId: string; userId: string }> => {
    const { userId } = ctx.auth;

    if (!userId || isShareUser(userId)) {
        throw new LunoraError("UNAUTHORIZED", "not signed in");
    }

    const identity: Record<string, unknown> = (await ctx.auth.getIdentity()) ?? {};
    const organizationId = claim(identity, "activeOrganizationId");

    if (organizationId === undefined) {
        throw new LunoraError("UNPROCESSABLE", "no active organization: create or switch to one first");
    }

    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "call this on the active organization's shard ({ shardKey: organizationId })");
    }

    if (!isClientRole(claim(identity, "orgRole")) || claim(identity, "mcpClient") !== undefined || claim(identity, "apiClient") !== undefined) {
        throw new LunoraError("FORBIDDEN", "only a client of the organization may do this");
    }

    return { organizationId, userId };
};

/**
 * Whether the client `userId` sees `site` (plan 034): access is derived. The site's client has a contact row for them. Moving a
 * site to another client takes the old client's contacts away at once, because the contact rows belong to the client.
 */
export const clientSees = async (ctx: QueryCtx, organizationId: string, userId: string, site: Doc<"sites">): Promise<boolean> => {
    const { clientId } = site;

    if (site.organizationId !== organizationId || clientId === undefined || clientId === null) {
        return false;
    }

    const contact = await ctx.db
        .query("client_contacts")
        .withIndex("byClientUser", (q) => q.eq("clientId", clientId).eq("userId", userId))
        .first();

    return contact !== null && contact.organizationId === organizationId;
};

/**
 * The verified client, and the site when it is one of theirs ({@link clientSees}) and the organisation's plan still has client
 * access (a downgrade hides the view, like branding). An unassigned site, another organisation's and an unknown one all answer
 * `NOT_FOUND`, so a client cannot tell which sites exist.
 */
export const requireClientSite = async (ctx: QueryCtx, siteId: Id<"sites">): Promise<{ organizationId: string; site: Doc<"sites">; userId: string }> => {
    const { organizationId, userId } = await requireClientAccess(ctx);
    const site = await ctx.db.get("sites", siteId);

    if (!site || !(await clientSees(ctx, organizationId, userId, site))) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return { organizationId, site, userId };
};

/** {@link requireClient}, and that the organisation's plan has client access (`limits.whiteLabel`, the Agency plan). */
export const requireClientAccess = async (ctx: QueryCtx): Promise<{ organizationId: string; userId: string }> => {
    const caller = await requireClient(ctx);

    if (!(await orgPlan(ctx, caller.organizationId)).plan.limits.whiteLabel) {
        throw new LunoraError("FORBIDDEN", "client access is part of the Agency plan");
    }

    return caller;
};
