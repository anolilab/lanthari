import { createFileRoute } from "@tanstack/react-router";

import { serveAgentMarkdown } from "~/components/agents/agent-markdown";

// The plain-text twin of the page at `/en/agents`; 404 while the MCP server is off.
export const Route = createFileRoute("/en/agents.md")({
    server: { handlers: { GET: async () => serveAgentMarkdown("en") } },
});
