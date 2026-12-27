/**
 * The numbers the MCP server and the HTTP API enforce and the pages for agents and for the API state. Plain data and no imports, so the web layer can
 * put them into a page without pulling in the server code that applies them (as `public-check-limits.ts` does for the free check). Each one is used by
 * the code that enforces it and by the page text, and `tests/unit/agent-limits.test.ts` keeps the two together.
 */
export const AGENT_LIMITS = {
    /** The lifetimes in days an organisation's API key can be given, besides none (`api-keys.ts`). */
    apiKeyLifetimesDays: [90, 365],
    /** Requests a minute for an API key (`api/routes.ts`). */
    keyRequestsPerMinute: 120,
    /** The longest note `set_finding_status` takes, in characters (`mcp/tools.ts`, `findings.setStatus`). */
    noteLength: 500,
    /** Findings a page of the API and of the MCP tools holds at most (`mcp/views.ts`). */
    pageSize: 100,
    /** The lifetimes in days a personal token can be given (`tokens.ts`). */
    tokenLifetimesDays: [30, 90, 365],
    /** Requests a minute a person may make on `/mcp`, with a personal token or an OAuth connection, before the answer is 429 (`http.ts`). */
    tokenRequestsPerMinute: 120,
} as const;
