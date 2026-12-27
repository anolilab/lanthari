import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as ratelimit from "../../lunora/ratelimit";
import schema from "../../lunora/schema";
import * as team from "../../lunora/team";
import * as tokens from "../../lunora/tokens";

/** The MCP flag (`MCP_ENABLED=0`) stops new tokens, not the sight of the ones that exist and their revocation. */

const store = vi.hoisted(() => ({ env: {} as Record<string, string>, keys: [] as { id: string; metadata: string; name: string; referenceId: string }[] }));

// The shared stand-in for the generated references, with the team module added: the token actions write their activity entry through it.
vi.mock("#lunora/_generated/internal.js", async () => {
    const shim = await vi.importActual<typeof import("../support/internal-shim")>("../support/internal-shim");
    const { recordTokenEvent } = await import("../../lunora/team");

    return { internal: new Proxy({}, { get: (_target, name: string) => (name === "team" ? { recordTokenEvent } : (shim.internal as Record<string, unknown>)[name]) }) };
});
vi.mock("cloudflare:workers", () => ({ env: store.env }));
vi.mock("../../lunora/auth/index", () => ({
    getAuth: () => ({
        $context: Promise.resolve({
            adapter: {
                delete: async ({ where }: { where: { value: string }[] }) => {
                    store.keys = store.keys.filter((key) => key.id !== where[0]?.value);
                },
                findMany: async ({ model, where }: { model: string; where?: { field: string; value: string | string[] }[] }) => {
                    if (model === "member") {
                        return [{ userId: "u1" }];
                    }

                    if (model !== "apikey") {
                        return [];
                    }

                    const wanted = where?.find((clause) => clause.field === "referenceId")?.value ?? [];

                    return store.keys.filter((key) => (Array.isArray(wanted) ? wanted : [wanted]).includes(key.referenceId));
                },
            },
        }),
        api: { createApiKey: async () => ({ id: "key-new", key: "secret" }) },
    }),
}));

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

const harness = () =>
    lunoraTest(schema, {
        functions: { "ratelimit:readBucket": ratelimit.readBucket, "ratelimit:writeBucket": ratelimit.writeBucket, "team:recordTokenEvent": team.recordTokenEvent },
        shardKey: ORG,
    }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    store.env.BETTER_AUTH_URL = "https://app.example";
    store.keys = [{ id: "key-1", metadata: JSON.stringify({ organizationId: ORG }), name: "CI", referenceId: "u1" }];
});

afterEach(() => {
    current?.close();
    current = undefined;
    delete store.env.MCP_ENABLED;
});

describe("personal tokens while the MCP server is switched off", () => {
    it("still lists and revokes a token, and the revoked token stays gone when the server is switched on again", async () => {
        const t = (current = harness());

        store.env.MCP_ENABLED = "0";
        expect(await t.action(tokens.list, {})).toMatchObject([{ id: "key-1", name: "CI" }]);
        await expect(t.action(tokens.revoke, { id: "key-1" })).resolves.toEqual({ revoked: true });
        expect(await t.action(tokens.list, {})).toEqual([]);

        delete store.env.MCP_ENABLED;
        expect(await t.action(tokens.list, {})).toEqual([]);
        expect(store.keys).toHaveLength(0);
        await expect(t.action(tokens.revoke, { id: "key-1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("still refuses to make a token", async () => {
        const t = (current = harness());

        store.env.MCP_ENABLED = "0";
        await expect(t.action(tokens.create, { days: 30, name: "new", write: false })).rejects.toMatchObject({ code: "NOT_FOUND" });

        delete store.env.MCP_ENABLED;
        await expect(t.action(tokens.create, { days: 30, name: "new", write: false })).resolves.toEqual({ id: "key-new", key: "secret" });
    });
});
