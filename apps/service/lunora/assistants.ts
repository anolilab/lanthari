/**
 * How many people have connected an AI assistant, for the platform admin's page of figures. Totals only: no person, organisation or client
 * leaves the server. The rows are better-auth's, in D1, reached through its adapter like the other auth tables are (`lunora/assignees.ts`).
 */
import { env } from "cloudflare:workers";
import { rateLimit } from "lunorash/ratelimit";

import type { ActionCtx } from "#lunora/_generated/server.js";
import { action } from "#lunora/_generated/server.js";

import type { AuthEnv } from "./auth/index.js";
import { getAuth } from "./auth/index.js";
import type { AssistantFamily } from "./lib/assistant-family.js";
import { ASSISTANT_FAMILIES, assistantFamily } from "./lib/assistant-family.js";
import { requirePlatformAdmin } from "./lib/platform-admin.js";
import { PERSONAL_CONFIG_ID } from "./mcp/auth.js";
import type { McpAuthEnv } from "./mcp/catalog.js";
import { isMcpEnabled } from "./mcp/catalog.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";

const adminLimits = { admin: { kind: "token bucket", period: 60_000, rate: 30 } } as const;
const limit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, adminLimits), "admin", { key: byCaller });

/** How far back a connection counts as used. */
const USED_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The most rows one read takes. Past it the figures are a lower bound, and `capped` says so. */
const READ_MAX = 10_000;

export interface AssistantFigures {
    /** People who connected the assistant, counted once per organisation however often they connected it. */
    connections: number;
    family: AssistantFamily;
    organizations: number;
    /** The connections that got a new access token in the last {@link USED_DAYS} days. */
    used: number;
}

export interface AssistantOverview {
    assistants: AssistantFigures[];
    capped: boolean;
    /** The personal tokens that still work, and those of them used in the last {@link USED_DAYS} days. */
    tokens: { total: number; used: number };
}

interface GrantRow {
    clientId: string;
    referenceId?: string | null;
    userId?: string | null;
}

/** A list column: an array, or the JSON text the adapter may hand back from D1. */
const addressesOf = (stored: unknown): string[] => {
    try {
        const list: unknown = typeof stored === "string" ? JSON.parse(stored) : stored;

        return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : [];
    } catch {
        return [];
    }
};

/** One person in one organisation. */
const pairOf = (row: GrantRow): string => JSON.stringify([row.userId ?? "", row.referenceId ?? ""]);

/** Joins the rows into figures. A client registers anew each time it is connected, so a person's grants for one assistant are counted once. */
const assistantFigures = (
    consents: readonly GrantRow[],
    clients: readonly { clientId: string; redirectUris?: unknown }[],
    recentTokens: readonly GrantRow[],
): AssistantFigures[] => {
    const familyOf = new Map(clients.map((client) => [client.clientId, assistantFamily(addressesOf(client.redirectUris))]));
    const grantOf = (row: GrantRow): string => JSON.stringify([row.clientId, pairOf(row)]);
    const recent = new Set(recentTokens.map((token) => grantOf(token)));

    return ASSISTANT_FAMILIES.map((family) => {
        const own = consents.filter((consent) => (familyOf.get(consent.clientId) ?? "other") === family);

        return {
            connections: new Set(own.map((consent) => pairOf(consent))).size,
            family,
            organizations: new Set(own.flatMap((consent) => consent.referenceId ?? [])).size,
            used: new Set(own.filter((consent) => recent.has(grantOf(consent))).map((consent) => pairOf(consent))).size,
        };
    });
};

/** The connected assistants and the personal tokens, as totals. Platform admin only. */
// lunora-advisor-exempt procedure_without_structured_event -- a read of totals; it changes nothing worth a log line
export const adminOverview = action.use(limit).action(async ({ ctx }): Promise<AssistantOverview> => {
    await requirePlatformAdmin(ctx);

    const now = Date.now();
    const since = new Date(now - USED_DAYS * DAY_MS);
    const { adapter } = await getAuth(env as unknown as AuthEnv).$context;
    const enabled = isMcpEnabled(env as unknown as McpAuthEnv);
    // With the MCP server off the provider's tables do not exist.
    const [consents, clients, recentTokens, keys] = await Promise.all([
        enabled ? adapter.findMany<GrantRow>({ limit: READ_MAX, model: "oauthConsent" }) : [],
        enabled ? adapter.findMany<{ clientId: string; redirectUris?: unknown }>({ limit: READ_MAX, model: "oauthClient" }) : [],
        enabled ? adapter.findMany<GrantRow>({ limit: READ_MAX, model: "oauthRefreshToken", sortBy: { direction: "desc", field: "createdAt" }, where: [{ field: "createdAt", operator: "gte", value: since }] }) : [],
        adapter.findMany<{ enabled?: boolean | null; expiresAt?: Date | number | string | null; lastRequest?: Date | number | string | null }>({
            limit: READ_MAX,
            model: "apikey",
            where: [{ field: "configId", value: PERSONAL_CONFIG_ID }],
        }),
    ]);
    const working = keys.filter((key) => key.enabled !== false && (key.expiresAt === null || key.expiresAt === undefined || new Date(key.expiresAt).getTime() > now));

    return {
        assistants: assistantFigures(consents, clients, recentTokens),
        capped: [consents, clients, recentTokens, keys].some((rows) => rows.length === READ_MAX),
        tokens: { total: working.length, used: working.filter((key) => key.lastRequest != null && new Date(key.lastRequest) >= since).length },
    };
});
