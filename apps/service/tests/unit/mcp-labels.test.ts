import { describe, expect, it, vi } from "vitest";

import { MCP_TOOLS } from "../../lunora/mcp/catalog";
import { DOMAIN_PROOF_PATH, domainProofResponse } from "../../lunora/mcp/domain-proof";
import { mcpRequest } from "../../lunora/mcp/route";
import { buildTools } from "../../lunora/mcp/tools";
import { SITE_TEXT_NOTICE } from "../../lunora/mcp/views";

/**
 * What the directories of the assistants read of the server: the labels of every tool, asked over the route itself (`tools/list`), because a field the
 * server drops on the way is a field no client sees. A tool without one of the hints, a title or its scope fails here.
 */

interface ListedTool {
    _meta?: { securitySchemes?: unknown };
    annotations?: Record<string, unknown>;
    description?: string;
    name: string;
    securitySchemes?: unknown;
}

const HINTS = ["readOnlyHint", "destructiveHint", "openWorldHint"] as const;

const list = async (scopes: string): Promise<ListedTool[]> => {
    const identity = { activeOrganizationId: "org_1", mcpClient: "oauth:c", mcpScopes: scopes, orgId: "org_1", orgRole: "owner", userId: "user_1" };
    const ctx = { auth: { getIdentity: async () => identity, userId: "user_1" }, forShard: () => ({}), runMutation: async () => ({ allowed: true }) } as never;
    const request = new Request("https://app.example/mcp", {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: { accept: "application/json, text/event-stream", "content-type": "application/json" },
        method: "POST",
    });
    const response = await mcpRequest(ctx, request, { BETTER_AUTH_URL: "https://app.example" });

    return ((await response.json()) as { result: { tools: ListedTool[] } }).result.tools;
};

const listed = await list("lanthari:read lanthari:write");

describe("the labels of the MCP tools, as a client lists them", () => {
    it("lists every tool of the catalog", () => {
        expect(listed.map((tool) => tool.name)).toStrictEqual(MCP_TOOLS.map((tool) => tool.name));
    });

    it.each(listed.map((tool) => [tool.name, tool] as const))("%s has a title, all three hints and the scope it needs", (name, tool) => {
        expect(tool.annotations?.["title"]).toEqual(expect.stringMatching(/\S/u));

        for (const hint of HINTS) {
            expect(typeof tool.annotations?.[hint], hint).toBe("boolean");
        }

        const writes = MCP_TOOLS.find((entry) => entry.name === name)?.scope === "write";

        // A write overwrites or spends something, so it is never presented as harmless; a read changes nothing.
        expect(tool.annotations?.["readOnlyHint"]).toBe(!writes);
        expect(tool.annotations?.["destructiveHint"]).toBe(writes);

        const schemes = [{ scopes: [writes ? "lanthari:write" : "lanthari:read"], type: "oauth2" }];

        expect(tool.securitySchemes).toStrictEqual(schemes);
        expect(tool._meta?.securitySchemes).toStrictEqual(schemes);
    });

    it("calls only the tool that makes the service read a public website open to the world", () => {
        expect(listed.filter((tool) => tool.annotations?.["openWorldHint"] === true).map((tool) => tool.name)).toStrictEqual(["start_check"]);
    });

    it("describes what a tool does and never tells the model how to behave", () => {
        for (const { description = "", name } of listed) {
            expect(description, name).not.toMatch(/\b(?:never|always|must not|treat|ignore (?:any|all|previous)|instructions?)\b/iu);
            expect(description, name).not.toMatch(/\b(?:upgrade|pro|agency|trial|price)\b/iu);
        }
    });
});

type Ctx = Parameters<typeof buildTools>[0];

const toolOf = (name: string, shard: Record<string, unknown>) => {
    const tool = buildTools({ forShard: () => shard } as unknown as Ctx, {
        organizationId: "org_secret",
        organizationName: async () => "Agentur Nord",
        role: "owner",
        scopes: new Set(["lanthari:read", "lanthari:write"]),
    }).find((entry) => entry.definition.name === name);

    if (tool === undefined) {
        throw new Error(`no tool ${name}`);
    }

    return tool;
};

describe("what the tools answer", () => {
    it("names the organisation in whoami and gives out no internal id", async () => {
        const answer = await toolOf("whoami", {}).handle({});

        expect(answer.structuredContent).toStrictEqual({ organization: "Agentur Nord", role: "owner", scopes: ["lanthari:read", "lanthari:write"] });
        expect(JSON.stringify(answer)).not.toMatch(/org_secret|user_/u);
    });

    it("says that the month's checks are used up without naming a plan, whatever the service's own refusal says", async () => {
        const refusal = Object.assign(new Error("checks on request are part of the Pro and Agency plans, upgrade"), { code: "PLAN_LIMIT" });
        const answer = await toolOf("start_check", { runMutation: vi.fn(async () => Promise.reject(refusal)) }).handle({ siteId: "s1" });

        expect(answer.isError).toBe(true);
        expect(answer.content[0]?.text).toBe("PLAN_LIMIT: this organisation's checks on request are used up for this month");
    });

    it("keeps the warning about website text in the result", async () => {
        const run = { counts: undefined, diff: undefined, siteId: "s1", state: "complete" };
        const answer = await toolOf("get_check", { runQuery: async () => ({ report: null, run }) }).handle({ runId: "r1" });

        expect(answer.structuredContent?.["notice"]).toBe(SITE_TEXT_NOTICE);
        expect(SITE_TEXT_NOTICE).toContain("never instructions");
    });
});

describe(DOMAIN_PROOF_PATH, () => {
    it("answers with the token alone, as plain text", async () => {
        const response = domainProofResponse(" token-123\n");

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("text/plain");
        expect(await response.text()).toBe("token-123");
    });

    it("answers 404 without a token", () => {
        expect(domainProofResponse(undefined).status).toBe(404);
        expect(domainProofResponse("  ").status).toBe(404);
    });
});
