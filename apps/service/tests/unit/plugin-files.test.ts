import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { MCP_PATH, MCP_SERVER, MCP_TOOLS } from "../../lunora/mcp/catalog";
import { SITE_URL } from "../../src/brand";
import { PLUGIN_BUNDLE_VERSION } from "../../src/components/integrations/integrations-content";

/** The plugin for AI assistants (`plugins/lanthari`): one version, one address and the server's own name in every manifest, and a skill that only reads. */

const root = new URL("../../../../", import.meta.url);
const text = (path: string): string => readFileSync(new URL(path, root), "utf8");
const json = (path: string) => JSON.parse(text(path)) as Record<string, unknown> & { version?: string };

const ENDPOINT = `${SITE_URL}${MCP_PATH}`;
const VERSIONED = ["plugins/lanthari/plugin.json", "plugins/lanthari/.claude-plugin/plugin.json", "plugins/lanthari/.cursor-plugin/plugin.json", "plugins/lanthari/server.json", "gemini-extension.json"];

describe("the plugin for AI assistants", () => {
    it("has one version in every manifest", () => {
        expect(new Set(VERSIONED.map((path) => json(path).version)).size).toBe(1);
    });

    it("names the server's address, and no other, wherever a server is configured", () => {
        const configured = [...VERSIONED, "plugins/lanthari/.mcp.json", "plugins/lanthari/mcp.json"].flatMap((path) => [...text(path).matchAll(/"(?:url|httpUrl)": "([^"]+\/mcp)"/gu)].map((match) => match[1]));

        expect(configured).toHaveLength(5);
        expect(new Set(configured)).toStrictEqual(new Set([ENDPOINT]));
    });

    it("is published in the MCP registry under the name the server announces", () => {
        const server = json("plugins/lanthari/server.json");

        expect(server["name"]).toBe(MCP_SERVER.name);
        // The registry's limit.
        expect(String(server["description"]).length).toBeLessThanOrEqual(100);
    });

    it("has a skill that calls only tools the server has, and none that writes", () => {
        const skill = text("plugins/lanthari/skills/lanthari-work-plan/SKILL.md");
        const named = [...skill.matchAll(/`([a-z]+(?:_[a-z]+)+)`/gu)].map((match) => match[1]);

        expect(named.length).toBeGreaterThan(0);

        for (const name of named) {
            expect(MCP_TOOLS.find((tool) => tool.name === name)?.scope, name).toBe("read");
        }
    });

    it("has the public bundle with the same version, every plugin file and a copy of the skill", () => {
        const version = json("plugins/lanthari/plugin.json").version;
        const manifest = json("apps/service/public/downloads/lanthari-plugin.json") as { files?: string[]; skill?: string; version?: string; zip?: string };

        expect(PLUGIN_BUNDLE_VERSION).toBe(version);
        expect(manifest.version).toBe(version);
        expect(manifest.zip).toBe(`lanthari-plugin-${String(version)}.zip`);
        expect(manifest.skill).toBe("lanthari-work-plan-SKILL.md");
        expect(manifest.files).toContain("lanthari/skills/lanthari-work-plan/SKILL.md");
        expect(manifest.files).toContain("lanthari/.claude-plugin/plugin.json");
        expect(existsSync(new URL(`apps/service/public/downloads/lanthari-plugin-${String(version)}.zip`, root))).toBe(true);
        expect(text("apps/service/public/downloads/lanthari-work-plan-SKILL.md")).toBe(text("plugins/lanthari/skills/lanthari-work-plan/SKILL.md"));
    });
});
