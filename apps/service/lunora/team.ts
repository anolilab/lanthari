/**
 * Support access to an organisation, as the team screen shows it.
 *
 * The members, invitations and roles themselves are better-auth's (organization plugin, called from the
 * browser through `src/auth-client.ts`); what lives here is the record of the platform admin's visits.
 * A platform admin who impersonates a member enters that member's organisations with the member's own
 * rights, so each of their organisations gets a feed entry, written on the organisation's own shard
 * through `recordActivity` and read back by owners and admins on the team page.
 */
import { LunoraError } from "@lunora/errors";

import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { rlsInternalMutation, rlsQuery } from "./policies/index.js";
import { recordActivity } from "./saas/index.js";

/** The feed actions this module writes; the team page words them. */
export const SUPPORT_ACTIONS = ["support.impersonation_started", "support.impersonation_stopped"] as const;

const FEED_LENGTH = 20;
const FEED_SCAN = 100;

/**
 * Record that a platform admin started or stopped acting as `memberId` in this organisation. Internal:
 * better-auth's hook in `lunora/auth/index.ts` calls it, on the organisation's shard, after the impersonation
 * itself went through. The shard key is the organisation, so the entry cannot land in another one.
 */
export const recordSupportAccess = rlsInternalMutation
    .input({
        action: v.union(v.literal("support.impersonation_started"), v.literal("support.impersonation_stopped")),
        adminId: v.string(),
        memberId: v.string(),
        organizationId: v.string(),
    })
    .mutation(async ({ args: { action, adminId, memberId, organizationId }, ctx }): Promise<void> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "the entry belongs on the organization's own shard");
        }

        await recordActivity(ctx, { action, actorId: adminId, organizationId, subjectId: memberId, subjectType: "support" });
        ctx.log.info(action, { organizationId, subjectId: memberId });
    });

/** Record that a personal MCP token or an organisation's API key was made or revoked. Internal: `lunora/tokens.ts` calls it on the organisation's shard. */
export const recordTokenEvent = rlsInternalMutation
    .input({ action: v.union(v.literal("api.key_created"), v.literal("api.key_revoked"), v.literal("mcp.token_created"), v.literal("mcp.token_revoked")), actorId: v.string(), organizationId: v.string(), tokenId: v.string() })
    .mutation(async ({ args: { action, actorId, organizationId, tokenId }, ctx }): Promise<void> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "the entry belongs on the organization's own shard");
        }

        await recordActivity(ctx, { action, actorId, organizationId, subjectId: tokenId, subjectType: "token" });
    });

/**
 * Record that a person's personal tokens for this organisation were deleted because they left, were removed, lost the right to make
 * tokens, or were admitted again. Internal: better-auth's member hooks call it on the organisation's shard, only when a token went.
 * The entry carries the member's id and a count, no token, name or secret; nobody acts on it, so the actor is the system.
 */
export const recordTokensDropped = rlsInternalMutation
    .input({ count: v.number(), memberId: v.string(), organizationId: v.string() })
    .mutation(async ({ args: { count, memberId, organizationId }, ctx }): Promise<void> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "the entry belongs on the organization's own shard");
        }

        await recordActivity(ctx, { action: "mcp.tokens_dropped", actorId: "system", meta: { count }, organizationId, subjectId: memberId, subjectType: "member" });
        ctx.log.info("mcp.tokens_dropped", { count, organizationId, subjectId: memberId });
    });

/**
 * Record that a member deleted their own account, on each organisation they belonged to. Internal: better-auth's
 * `afterDelete` hook calls it on the organisation's shard. The entry names the user only by id.
 */
export const recordAccountDeleted = rlsInternalMutation
    .input({ memberId: v.string(), organizationId: v.string() })
    .mutation(async ({ args: { memberId, organizationId }, ctx }): Promise<void> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "the entry belongs on the organization's own shard");
        }

        await recordActivity(ctx, { action: "member.left", actorId: memberId, organizationId, subjectId: memberId, subjectType: "member" });
        ctx.log.info("member.left", { organizationId, subjectId: memberId });
    });

export interface SupportEntry {
    action: (typeof SUPPORT_ACTIONS)[number];
    actorId: string;
    at: number;
    subjectId?: string;
}

/** The latest support visits to the organisation, newest first. Owners and admins only. */
export const activity = rlsQuery.query(async ({ ctx }): Promise<SupportEntry[]> => {
    const { organizationId } = await requireAction(ctx, "team.activity");
    const rows = await ctx.db
        .query("saas_activity")
        .withIndex("byOrgCreatedAt", (q) => q.eq("organizationId", organizationId))
        .order("desc")
        .take(FEED_SCAN);

    return rows
        .filter((row): row is typeof row & { action: SupportEntry["action"] } => (SUPPORT_ACTIONS as ReadonlyArray<string>).includes(row.action))
        .slice(0, FEED_LENGTH)
        .map((row) => ({ action: row.action, actorId: row.actorId, at: row.createdAt, ...(row.subjectId === undefined ? {} : { subjectId: row.subjectId }) }));
});
