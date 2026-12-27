/**
 * The organisation's API keys (`/api/v1`): what a deploy pipeline or a script uses to start a check and read the result without a
 * person's sign-in. A key belongs to the organisation, not to the person who made it, so it goes on working when that person leaves;
 * owners and admins make and revoke them (`api.keys`). It has a name and a scope, `read` or `read` and `run`, optionally an expiry,
 * and is shown once, at creation. Only its hash is stored; the plugin records when it was last used. Revoking works at once.
 *
 * Unlike a personal token (`lunora/tokens.ts`), none of this depends on the MCP server being switched on.
 */
import { env as workerEnv } from "cloudflare:workers";
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { API_CONFIG_ID } from "./api/auth.js";
import type { AuthEnv } from "./auth/index.js";
import { getAuth } from "./auth/index.js";
import { requireAction } from "./authz.js";
import { apiKeyScope } from "./lib/api-key-scope.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";
import { planLimitError } from "./lib/refusal.js";

const env = workerEnv as unknown as AuthEnv;
const keyLimits = { keys: { kind: "token bucket", period: 60_000, rate: 20 } } as const;
const DAY_SECONDS = 86_400;

export interface ApiKeyRow {
    createdAt: number;
    expiresAt: number | null;
    id: string;
    /** When the key was last used to ask for something; `null` before the first time. */
    lastUsedAt: number | null;
    name: string;
    scope: "read" | "run";
    /** The first characters of the key, to recognise it; the key itself is shown once, at creation. */
    start: string | null;
}

interface ApiKeyRecord {
    configId?: string | null;
    createdAt: Date | number | string;
    enabled?: boolean | null;
    expiresAt?: Date | number | string | null;
    id: string;
    lastRequest?: Date | number | string | null;
    name?: string | null;
    permissions?: unknown;
    referenceId: string;
    start?: string | null;
}

/** The two endpoints of the plugin used here; `LunoraAuth`'s type does not carry plugin endpoints. */
interface ApiKeyApi {
    createApiKey: (input: {
        body: { configId: string; expiresIn?: number; metadata: Record<string, string>; name: string; organizationId: string; permissions: Record<string, string[]>; userId: string };
    }) => Promise<{ id: string; key: string }>;
}

const epoch = (value: Date | number | string | null | undefined): number | null => (value === null || value === undefined ? null : new Date(value).getTime());

/** The organisation's API keys, the plugin's other configurations left out. */
const organisationKeys = async (organizationId: string): Promise<ApiKeyRecord[]> => {
    const { adapter } = await getAuth(env).$context;
    const rows = await adapter.findMany<ApiKeyRecord>({ limit: 500, model: "apikey", where: [{ field: "referenceId", value: organizationId }] });

    return rows.filter((row) => row.configId === API_CONFIG_ID);
};

const limit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, keyLimits), "keys", { key: byCaller });

// lunora-advisor-exempt procedure_without_structured_event -- a read of the key list the caller may see
export const list = action.use(limit).action(async ({ ctx }): Promise<ApiKeyRow[]> => {
    const { organizationId } = await requireAction(ctx, "api.keys");

    return (await organisationKeys(organizationId))
        .filter((row) => row.enabled !== false)
        .map((row) => ({ createdAt: epoch(row.createdAt) ?? 0, expiresAt: epoch(row.expiresAt), id: row.id, lastUsedAt: epoch(row.lastRequest), name: row.name ?? "", scope: apiKeyScope(row), start: row.start ?? null }));
});

export const create = action
    .input({ days: v.union(v.literal(0), v.literal(90), v.literal(365)), name: v.string().min(1).max(80), scope: v.union(v.literal("read"), v.literal("run")) })
    .use(limit)
    .action(async ({ args, ctx }): Promise<{ id: string; key: string }> => {
        const { organizationId, userId } = await requireAction(ctx, "api.keys");

        // The API is part of Pro and Agency; the plan is read on the server, a running trial counts as Pro.
        if (!(await ctx.runQuery(internal.api_access.allowed, { organizationId }))) {
            throw planLimitError("the API is part of the Pro and Agency plans");
        }

        // Support acting as the person may look, not hand out a credential that outlives the visit.
        if ((await ctx.auth.getIdentity())?.impersonated === true) {
            throw new LunoraError("FORBIDDEN", "no keys while acting as someone else");
        }

        const created = await (getAuth(env).api as unknown as ApiKeyApi).createApiKey({
            body: {
                configId: API_CONFIG_ID,
                ...(args.days === 0 ? {} : { expiresIn: args.days * DAY_SECONDS }),
                metadata: { createdBy: userId },
                name: args.name,
                organizationId,
                permissions: { lanthariApi: args.scope === "run" ? ["read", "run"] : ["read"] },
                userId,
            },
        });

        await ctx.runMutation(internal.team.recordTokenEvent, { action: "api.key_created", actorId: userId, organizationId, tokenId: created.id });
        ctx.log.info("api.key_created", { organizationId, scope: args.scope });

        return { id: created.id, key: created.key };
    });

export const revoke = action
    .input({ id: v.string().max(200) })
    .use(limit)
    .action(async ({ args, ctx }): Promise<{ revoked: boolean }> => {
        const { organizationId, userId } = await requireAction(ctx, "api.keys");
        // Only a key of this organisation, and only of the API's configuration.
        const target = (await organisationKeys(organizationId)).find((row) => row.id === args.id);

        if (!target) {
            throw new LunoraError("NOT_FOUND", "key not found");
        }

        const { adapter } = await getAuth(env).$context;

        await adapter.delete({ model: "apikey", where: [{ field: "id", value: target.id }] });
        await ctx.runMutation(internal.team.recordTokenEvent, { action: "api.key_revoked", actorId: userId, organizationId, tokenId: target.id });
        ctx.log.info("api.key_revoked", { organizationId });

        return { revoked: true };
    });
