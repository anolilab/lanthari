import { createFileRoute } from "@tanstack/react-router";

import { serveAgentMarkdown } from "~/components/agents/agent-markdown";

// The plain-text twin of the page at `/ki-agenten`; 404 while the MCP server is off.
export const Route = createFileRoute("/ki-agenten.md")({
    server: { handlers: { GET: async () => serveAgentMarkdown("de") } },
});
