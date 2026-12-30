/**
 * The `/mcp` request handler (`lunora/http.ts` registers it): `lunora/mcp/identity.ts` turns an MCP access token or a personal token into an
 * identity before this runs; without one the answer is 401 with the pointer to the discovery document, so a client starts its OAuth flow. A
 * person's requests are counted once the identity is known, 120 a minute whatever the credential, and the one over the limit is answered 429
 * before any tool is built. The tools (`lunora/mcp/tools.ts`) call public functions under that identity, so `requireAction` decides every call.
 */
import { createToolServer, serveStateless } from "@lunora/mcp";
import type { httpAction } from "lunorash/server";

import { internal } from "../_generated/internal";
import type { AuthEnv } from "../auth/index";
import { getAuth } from "../auth/index";
import { AGENT_LIMITS } from "../lib/agent-limits";
import { consoleLog, COUNT_WAIT_MS, countSafely } from "../lib/count-event";
import { metricOfToolCall } from "../lib/metrics";
import type { McpAuthEnv } from "./catalog";
import { isMcpEnabled, MCP_PATH, MCP_SERVER, mcpResource } from "./catalog";
import { buildTools } from "./tools";

type HttpCtx = Parameters<Parameters<typeof httpAction>[0]>[0];

/** The organisation's name, from the auth tables. */
const organizationName = async (env: McpAuthEnv, organizationId: string): Promise<string | undefined> => {
    const { adapter } = await getAuth(env as AuthEnv).$context;

    return (await adapter.findOne<{ name: string }>({ model: "organization", where: [{ field: "id", value: organizationId }] }))?.name;
};

export const mcpRequest = async (ctx: HttpCtx, request: Request, authEnv: McpAuthEnv): Promise<Response> => {
    if (!isMcpEnabled(authEnv)) {
        return new Response("Not found", { status: 404 });
    }

    const identity: Record<string, unknown> = (await ctx.auth.getIdentity()) ?? {};
    const userId = ctx.auth.userId;
    const { activeOrganizationId, mcpScopes, orgRole } = identity;

    if (!userId || typeof mcpScopes !== "string" || typeof activeOrganizationId !== "string") {
        const metadata = `${new URL(mcpResource(authEnv)).origin}/.well-known/oauth-protected-resource${MCP_PATH}`;

        return Response.json({ error: "unauthorized" }, { headers: { "www-authenticate": `Bearer resource_metadata="${metadata}"` }, status: 401 });
    }

    const allowed = (await ctx.runMutation(internal.abuse.take, { key: `mcp:${userId}`, limit: AGENT_LIMITS.tokenRequestsPerMinute, windowMs: 60_000 })) as { allowed: boolean };

    if (!allowed.allowed) {
        await countSafely(consoleLog, "assistant_rate_limited", async () => ctx.runMutation(internal.metrics.increment, { at: Date.now(), metric: "assistant_rate_limited" }), COUNT_WAIT_MS);

        return Response.json({ error: "rate_limited" }, { headers: { "retry-after": "60" }, status: 429 });
    }

    const tools = buildTools(ctx, {
        organizationId: activeOrganizationId,
        organizationName: async () => organizationName(authEnv, activeOrganizationId),
        role: typeof orgRole === "string" ? orgRole : "",
        scopes: new Set(mcpScopes.split(" ")),
    });
    const server = await createToolServer({ ...MCP_SERVER }, tools, undefined, {
        // Neither awaited by the answer nor able to fail it; `waitUntil` keeps the count alive once the answer is sent.
        onToolCall: (call) => {
            const counted = countSafely(consoleLog, metricOfToolCall(call), async () => ctx.runMutation(internal.metrics.toolCalled, call), COUNT_WAIT_MS);

            ctx.waitUntil?.(counted);
        },
    });

    return serveStateless(server, request);
};
