/**
 * The two lines a person copies to connect a coding agent to the MCP server, written once for the settings page and the agent page: the
 * Claude Code command and the generic `mcpServers` block. `headers` is the personal-token variant of the block.
 */

export const connectCommand = (name: string, endpoint: string): string => `claude mcp add --transport http ${name} ${endpoint}`;

export const connectConfig = (name: string, endpoint: string, headers?: Record<string, string>): string =>
    JSON.stringify({ mcpServers: { [name]: { type: "http", url: endpoint, ...(headers === undefined ? {} : { headers }) } } }, undefined, 2);
