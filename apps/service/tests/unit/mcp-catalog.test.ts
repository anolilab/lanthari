import { describe, expect, it } from "vitest";

import { MCP_TOOLS } from "../../lunora/mcp/catalog";
import { buildTools } from "../../lunora/mcp/tools";

/** The tools the pages list are the tools the server registers: names, the scope that opens each, and the arguments. */

type Ctx = Parameters<typeof buildTools>[0];

const toolsFor = (scopes: string[]) => buildTools({ forShard: () => ({}) } as unknown as Ctx, { organizationId: "org_1", organizationName: async () => "Org", role: "owner", scopes: new Set(scopes) });

const argumentsOf = (schema: unknown): string[] => {
    const { properties = {}, required = [] } = schema as { properties?: Record<string, unknown>; required?: string[] };

    return Object.keys(properties).map((name) => (required.includes(name) ? name : `${name}?`));
};

describe("the MCP tool catalog", () => {
    const read = toolsFor(["lanthari:read"]);
    const all = toolsFor(["lanthari:read", "lanthari:write"]);

    it("lists exactly the tools the server registers, in the same order", () => {
        expect(MCP_TOOLS.map((tool) => tool.name)).toStrictEqual(all.map((tool) => tool.definition.name));
    });

    it("puts a tool in the read scope exactly when a read-only token gets it", () => {
        expect(MCP_TOOLS.filter((tool) => tool.scope === "read").map((tool) => tool.name)).toStrictEqual(read.map((tool) => tool.definition.name));
        expect(toolsFor([])).toStrictEqual([]);
    });

    it("names the arguments each tool takes, the optional ones with a question mark", () => {
        for (const tool of all) {
            const entry = MCP_TOOLS.find((candidate) => candidate.name === tool.definition.name);
            const listed = (entry?.input ?? "").split(",").map((name) => name.trim()).filter(Boolean);

            expect(listed.toSorted(), tool.definition.name).toStrictEqual(argumentsOf(tool.definition.inputSchema).toSorted());
        }
    });

    it("has a one-line description in each language, and none that promises", () => {
        for (const tool of MCP_TOOLS) {
            expect(tool.summary.de.length).toBeGreaterThan(10);
            expect(tool.summary.en.length).toBeGreaterThan(10);
            expect(`${tool.summary.de} ${tool.summary.en}`).not.toMatch(/garantiert|sicher|guarantee/iu);
        }
    });
});
