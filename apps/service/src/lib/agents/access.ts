/**
 * Whether the agent pages exist, and the origin they publish. The pages describe the MCP server, so they exist exactly when it does:
 * the server on (not `MCP_ENABLED=0`) and an origin to bind the tokens to (`lunora/mcp/catalog.ts`). Server only: it reads the Worker's variables.
 */
import { readEnv } from "../../../lunora/lib/env";
import { mcpOrigin } from "../../../lunora/mcp/catalog";
import { AGENTS_OFF } from "../site-flags";
import type { AgentAccess } from "../site-flags";

export { AGENTS_OFF };
export type { AgentAccess };

export const readAgentAccess = async (): Promise<AgentAccess> => {
    const origin = mcpOrigin({ BETTER_AUTH_URL: await readEnv({}, "BETTER_AUTH_URL"), MCP_ENABLED: await readEnv({}, "MCP_ENABLED") });

    return origin === undefined ? AGENTS_OFF : { enabled: true, origin };
};
