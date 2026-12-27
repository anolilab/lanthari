/**
 * Personal tokens for the MCP server (plan 012, step 8): what a headless agent or a CI job uses instead of the OAuth
 * sign-in. A token belongs to the person who made it and to one organisation (`metadata.organizationId`), reads, or reads
 * and writes, and expires. The MCP layer re-checks the membership on every request, so a person who leaves loses access.
 *
 * Owners and admins only (`mcp.tokens`). The permissions and the organisation are set here, on the server: better-auth
 * refuses them from a client request.
 */
import { env as workerEnv } from "cloudflare:workers";
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import { action, v } from "#lunora/_generated/server.js";

import type { AuthEnv } from "./auth/index.js";
import { getAuth } from "./auth/index.js";
import { requireAction } from "./authz.js";
import { AGENT_LIMITS } from "./lib/agent-limits.js";
import { can } from "./lib/permissions.js";
import { tokenWrites } from "./lib/token-metadata.js";
import { readOrganizationTokens } from "./lib/token-rows.js";
import type { TokenAdapter } from "./lib/token-rows.js";
import { isMcpEnabled } from "./mcp/catalog.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";

const env = workerEnv as unknown as AuthEnv;
const tokenLimits = { tokens: { kind: "token bucket", period: 60_000, rate: 20 } } as const;
const DAY_SECONDS = 86_400;
/** Widened from the tuple of literals, so `includes` takes the number a caller sends. */
const LIFETIMES: ReadonlyArray<number> = AGENT_LIMITS.tokenLifetimesDays;

export interface TokenRow {
    createdAt: number;
    expiresAt: number | null;
    id: string;
    /** Whether the caller made it. An owner sees every token of the organisation and may revoke any. */
    mine: boolean;
    name: string;
    /** Who made it. */
    ownerName: string;
    /** The first characters of the token, to recognise it; the token itself is shown once, at creation. */
    start: string | null;
    write: boolean;
}

interface ApiKeyRecord {
    createdAt: Date | number | string;
    enabled?: boolean | null;
    expiresAt?: Date | number | string | null;
    id: string;
    metadata?: unknown;
    name?: string | null;
    permissions?: unknown;
    referenceId: string;
    start?: string | null;
}

/** The one endpoint of the `apiKey` plugin used here; `LunoraAuth`'s type does not carry plugin endpoints. */
interface ApiKeyApi {
    createApiKey: (input: {
        body: { expiresIn: number; metadata: Record<string, string>; name: string; permissions: Record<string, string[]>; userId: string };
    }) => Promise<{ id: string; key: string }>;
}

const epoch = (value: Date | number | string | null | undefined): number | null => (value === null || value === undefined ? null : new Date(value).getTime());

export { tokenOrganization, tokenWrites } from "./lib/token-metadata.js";

const requireEnabled = (): void => {
    if (!isMcpEnabled(env)) {
        throw new LunoraError("NOT_FOUND", "the MCP server is not enabled");
    }
};

/** The tokens the caller may see in the active organisation: their own, or, for an owner, every member's. */
const visibleTokens = async (userId: string, organizationId: string, all: boolean): Promise<(ApiKeyRecord & { ownerName: string })[]> => {
    const { adapter } = await getAuth(env).$context;

    return readOrganizationTokens<ApiKeyRecord>(adapter as unknown as TokenAdapter, userId, organizationId, all);
};

// Listing and revoking do not look at the MCP flag: with the server switched off a person must still be able to see and end a token, which would otherwise work again when it is switched on.
// lunora-advisor-exempt procedure_without_structured_event -- a read of the token list the caller may see
export const list = action.use(rateLimit((ctx) => actionRateLimiter(ctx, tokenLimits), "tokens", { key: byCaller })).action(async ({ ctx }): Promise<TokenRow[]> => {
    const { organizationId, orgRole, userId } = await requireAction(ctx, "mcp.tokens");

    return (await visibleTokens(userId, organizationId, can(orgRole, "mcp.tokens.all")))
        .filter((row) => row.enabled !== false)
        .map((row) => ({
            createdAt: epoch(row.createdAt) ?? 0,
            expiresAt: epoch(row.expiresAt),
            id: row.id,
            mine: row.referenceId === userId,
            name: row.name ?? "",
            ownerName: row.ownerName,
            start: row.start ?? null,
            write: tokenWrites(row),
        }));
});

export const create = action
    .input({ days: v.union(v.literal(30), v.literal(90), v.literal(365)), name: v.string().min(1).max(80), write: v.boolean() })
    .use(rateLimit((ctx) => actionRateLimiter(ctx, tokenLimits), "tokens", { key: byCaller }))
    .action(async ({ args, ctx }): Promise<{ id: string; key: string }> => {
        requireEnabled();

        const { organizationId, userId } = await requireAction(ctx, "mcp.tokens");

        // Support acting as the person may look, not hand out a credential that outlives the visit.
        if ((await ctx.auth.getIdentity())?.impersonated === true) {
            throw new LunoraError("FORBIDDEN", "no tokens while acting as someone else");
        }

        const days = LIFETIMES.includes(args.days) ? args.days : 90;
        const created = await (getAuth(env).api as unknown as ApiKeyApi).createApiKey({
            body: {
                expiresIn: days * DAY_SECONDS,
                metadata: { organizationId },
                name: args.name,
                permissions: { lanthari: args.write ? ["read", "write"] : ["read"] },
                userId,
            },
        });

        await ctx.runMutation(internal.team.recordTokenEvent, { action: "mcp.token_created", actorId: userId, organizationId, tokenId: created.id });
        ctx.log.info("mcp.token_created", { organizationId, write: args.write });

        return { id: created.id, key: created.key };
    });

export const revoke = action
    .input({ id: v.string().max(200) })
    .use(rateLimit((ctx) => actionRateLimiter(ctx, tokenLimits), "tokens", { key: byCaller }))
    .action(async ({ args, ctx }): Promise<{ revoked: boolean }> => {
        const { organizationId, orgRole, userId } = await requireAction(ctx, "mcp.tokens");
        // Only a token of this organisation: its own for an admin, any member's for an owner.
        const target = (await visibleTokens(userId, organizationId, can(orgRole, "mcp.tokens.all"))).find((row) => row.id === args.id);

        if (!target) {
            throw new LunoraError("NOT_FOUND", "token not found");
        }

        const { adapter } = await getAuth(env).$context;

        await adapter.delete({ model: "apikey", where: [{ field: "id", value: target.id }] });
        await ctx.runMutation(internal.team.recordTokenEvent, { action: "mcp.token_revoked", actorId: userId, organizationId, tokenId: target.id });
        ctx.log.info("mcp.token_revoked", { organizationId });

        return { revoked: true };
    });
