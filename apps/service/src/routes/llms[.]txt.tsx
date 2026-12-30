import { createFileRoute } from "@tanstack/react-router";

import { buildLlmsTxt } from "~/lib/agents/llms-txt";
import { listBlogPosts } from "~/lib/blog/source";
import { readSiteFlags } from "~/lib/read-site-flags";

// The index for language models (llmstxt.org). It exists always; the section about agents and the API is left out while the MCP server is off, and the topic pages while `TOPIC_PAGES_INDEXED` is not `1`.
export const Route = createFileRoute("/llms.txt")({
    server: {
        handlers: {
            GET: async () => {
                const { agentAccess, topicPagesIndexed } = await readSiteFlags();

                const articles = [...(await listBlogPosts("de")), ...(await listBlogPosts("en"))];

                return new Response(buildLlmsTxt(agentAccess, topicPagesIndexed, articles), { headers: { "cache-control": "public, max-age=300", "content-type": "text/plain; charset=utf-8" } });
            },
        },
    },
});
