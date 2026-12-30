import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import schema from "../../lunora/schema";

/** The totals of connected assistants for the platform admin: who may read them, how reconnecting is counted, and that nobody is named. */

type Row = Record<string, unknown>;

const store = vi.hoisted(() => ({ env: {} as Record<string, string>, read: [] as string[], tables: {} as Record<string, Record<string, unknown>[]> }));

vi.mock("cloudflare:workers", () => ({ env: store.env }));
vi.mock("../../lunora/auth/index", () => ({
    getAuth: () => ({
        $context: Promise.resolve({
            adapter: {
                findMany: async ({ model, where = [] }: { model: string; where?: { field: string; operator?: string; value: unknown }[] }) => {
                    store.read.push(model);

                    return (store.tables[model] ?? []).filter((row) => where.every(({ field, operator, value }) => (operator === "gte" ? (row[field] as Date) >= (value as Date) : row[field] === value)));
                },
            },
        }),
    }),
}));

const assistants = await import("../../lunora/assistants");
const { assistantFamily } = await import("../../lunora/lib/assistant-family");

const NOW = Date.UTC(2026, 11, 27, 12);
const daysAgo = (days: number): Date => new Date(NOW - days * 86_400_000);
const client = (clientId: string, ...redirectUris: string[]): Row => ({ clientId, name: "Claude", redirectUris: JSON.stringify(redirectUris) });
const grant = (clientId: string, userId: string, referenceId: string, createdAt = daysAgo(1)): Row => ({ clientId, createdAt, referenceId, userId });

let current: { close: () => void } | undefined;

const as = (identity: Record<string, unknown>, shardKey = "__root__") => {
    const t = lunoraTest(schema, { shardKey });

    current = t;

    return t.withIdentity(identity);
};

const platform = { appRole: "admin", userId: "admin_1" };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    store.env["BETTER_AUTH_URL"] = "https://app.example";
    store.read = [];
    store.tables = {
        apikey: [
            { configId: "default", enabled: true, expiresAt: null, lastRequest: daysAgo(2) },
            { configId: "default", enabled: true, expiresAt: daysAgo(-5), lastRequest: daysAgo(45) },
            { configId: "default", enabled: true, expiresAt: daysAgo(1), lastRequest: daysAgo(2) },
            { configId: "organization", enabled: true, expiresAt: null, lastRequest: daysAgo(2) },
        ],
        oauthClient: [client("c1", "https://claude.ai/api/mcp/auth_callback"), client("c2", "https://claude.ai/api/mcp/auth_callback"), client("g1", "https://chatgpt.com/connector/oauth/abc"), client("x1", "https://evil.example/cb")],
        // Ada connected Claude twice for one organisation and once for another; Bob connected Claude, ChatGPT and something else.
        oauthConsent: [grant("c1", "ada", "org1"), grant("c2", "ada", "org1"), grant("c2", "ada", "org2"), grant("c1", "bob", "org1"), grant("g1", "bob", "org1"), grant("x1", "bob", "org1")],
        oauthRefreshToken: [grant("c2", "ada", "org1", daysAgo(3)), grant("c1", "bob", "org1", daysAgo(31))],
    };
});

afterEach(() => {
    current?.close();
    current = undefined;
    delete store.env["MCP_ENABLED"];
    vi.useRealTimers();
});

describe("the totals of connected assistants", () => {
    it("are for the platform admin on the root shard only", async () => {
        await expect(as({ activeOrganizationId: "org1", orgRole: "owner", userId: "ada" }).action(assistants.adminOverview, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(lunoraTest(schema, { shardKey: "__root__" }).action(assistants.adminOverview, {})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(as(platform, "org1").action(assistants.adminOverview, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(store.read).toEqual([]);
    });

    it("count a person once per organisation and assistant, and a use by its last token", async () => {
        const { assistants: rows, capped, tokens } = await as(platform).action(assistants.adminOverview, {});

        expect(rows.filter((row) => row.connections > 0)).toEqual([
            { connections: 3, family: "claude", organizations: 2, used: 1 },
            { connections: 1, family: "chatgpt", organizations: 1, used: 0 },
            { connections: 1, family: "other", organizations: 1, used: 0 },
        ]);
        expect(capped).toBe(false);
        // The expired token and the organisation's API key are not counted.
        expect(tokens).toEqual({ total: 2, used: 1 });
    });

    it("name no person, organisation or client", async () => {
        expect(JSON.stringify(await as(platform).action(assistants.adminOverview, {}))).not.toMatch(/ada|bob|org1|c1/u);
    });

    it("read no provider table while the MCP server is off", async () => {
        store.env["MCP_ENABLED"] = "0";

        const overview = await as(platform).action(assistants.adminOverview, {});

        expect(store.read).toEqual(["apikey"]);
        expect(overview.assistants.every((row) => row.connections === 0)).toBe(true);
    });
});

describe("the assistant a client belongs to", () => {
    it.each([
        [["https://claude.ai/api/mcp/auth_callback"], "claude"],
        [["https://claude.com/api/mcp/auth_callback", "https://claude.ai/api/mcp/auth_callback"], "claude"],
        [["https://chatgpt.com/connector/oauth/abc"], "chatgpt"],
        [["cursor://anysphere.cursor-mcp/oauth/callback"], "cursor"],
        [["http://127.0.0.1:43111/callback"], "local"],
        [["http://localhost:6274/callback", "https://claude.ai/cb"], "other"],
        [["https://claude.ai.example.com/cb"], "other"],
        [["https://notclaude.ai/cb"], "other"],
        [["http://claude.ai/cb"], "other"],
        [["not an address"], "other"],
        [[], "other"],
    ])("%j is %s", (addresses, family) => {
        expect(assistantFamily(addresses)).toBe(family);
    });
});
