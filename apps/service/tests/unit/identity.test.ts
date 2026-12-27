import { beforeEach, describe, expect, it, vi } from "vitest";

/** What the fake key store answers, and what it was asked. */
const store = {
    asked: [] as { configId?: string; key: string }[],
    key: undefined as Record<string, unknown> | undefined,
    members: new Map<string, string>(),
    valid: true,
};

vi.mock("../../lunora/auth/index", () => ({
    getAuth: () => ({
        $context: Promise.resolve({
            adapter: {
                findOne: async ({ model, where }: { model: string; where: { field: string; value: string }[] }) => {
                    if (model === "member") {
                        const role = store.members.get(where.map((entry) => entry.value).join("|"));

                        return role === undefined ? null : { role };
                    }

                    return { banned: false };
                },
            },
        }),
        api: {
            // The real plugin looks a key up under the configuration asked for; this one answers whatever key the test put in, so a caller that
            // does not check what came back is caught.
            verifyApiKey: async ({ body }: { body: { configId?: string; key: string } }) => {
                store.asked.push(body);

                return { key: store.key ?? null, valid: store.valid };
            },
        },
    }),
}));

const { apiIdentity } = await import("../../lunora/api/identity");
const { mcpIdentity } = await import("../../lunora/mcp/identity");

const ORG = "org_1";
const env = { BETTER_AUTH_URL: "https://app.example", MCP_ENABLED: "1" };

const apiRequest = (path = "/api/v1/sites", authorization: string | null = "Bearer lnth_secret"): Request => new Request(`https://app.example${path}`, { headers: authorization === null ? {} : { authorization } });
const mcpRequest = (): Request => new Request("https://app.example/mcp", { headers: { "x-api-key": "personal-secret" }, method: "POST" });

const apiKey = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ configId: "api", enabled: true, id: "k1", permissions: { lanthariApi: ["read", "run"] }, referenceId: ORG, ...overrides });
const personalToken = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    configId: "default",
    enabled: true,
    id: "t1",
    metadata: { organizationId: ORG },
    permissions: { lanthari: ["read", "write"] },
    referenceId: "user_1",
    ...overrides,
});

beforeEach(() => {
    store.asked = [];
    store.key = undefined;
    store.members = new Map([[`user_1|${ORG}`, "admin"]]);
    store.valid = true;
});

describe("apiIdentity", () => {
    it("turns a key of the API's configuration into an identity of its organisation, with the member role and the key's scopes", async () => {
        store.key = apiKey();

        await expect(apiIdentity(env, apiRequest())).resolves.toMatchObject({ activeOrganizationId: ORG, apiClient: "key:k1", apiScopes: "read run", orgId: ORG, orgRole: "member", userId: "apikey:k1" });
        expect(store.asked).toStrictEqual([{ configId: "api", key: "lnth_secret" }]);
    });

    it("gives a read key the read scope only", async () => {
        store.key = apiKey({ permissions: { lanthariApi: ["read"] } });

        expect((await apiIdentity(env, apiRequest()))?.apiScopes).toBe("read");
    });

    it("refuses a personal token that the store hands back, whatever configuration was asked for", async () => {
        store.key = personalToken();

        await expect(apiIdentity(env, apiRequest())).resolves.toBeUndefined();
    });

    it("refuses a key with no configuration at all: it is a personal token of before there were two", async () => {
        store.key = apiKey({ configId: null });

        await expect(apiIdentity(env, apiRequest())).resolves.toBeUndefined();
    });

    it("refuses a disabled key, a key the store says is not valid, and a key with no organisation", async () => {
        store.key = apiKey({ enabled: false });
        await expect(apiIdentity(env, apiRequest())).resolves.toBeUndefined();

        store.key = apiKey();
        store.valid = false;
        await expect(apiIdentity(env, apiRequest())).resolves.toBeUndefined();

        store.valid = true;
        store.key = apiKey({ referenceId: "" });
        await expect(apiIdentity(env, apiRequest())).resolves.toBeUndefined();
    });

    it("is no identity off /api/v1 or without a bearer key, and asks the store about neither", async () => {
        store.key = apiKey();

        await expect(apiIdentity(env, apiRequest("/api/auth/session"))).resolves.toBeUndefined();
        await expect(apiIdentity(env, apiRequest("/mcp"))).resolves.toBeUndefined();
        await expect(apiIdentity(env, apiRequest("/api/v1/sites", null))).resolves.toBeUndefined();
        await expect(apiIdentity(env, apiRequest("/api/v1/sites", "Basic abc"))).resolves.toBeUndefined();
        expect(store.asked).toHaveLength(0);
    });
});

describe("mcpIdentity", () => {
    it("turns a personal token into an identity of its organisation, asking for the default configuration", async () => {
        store.key = personalToken();

        await expect(mcpIdentity(env, mcpRequest())).resolves.toMatchObject({ activeOrganizationId: ORG, mcpClient: "token:t1", mcpScopes: "lanthari:read lanthari:write", orgRole: "admin", userId: "user_1" });
        expect(store.asked).toStrictEqual([{ configId: "default", key: "personal-secret" }]);
    });

    it("takes a token stored before there were two configurations", async () => {
        store.key = personalToken({ configId: null });

        await expect(mcpIdentity(env, mcpRequest())).resolves.toMatchObject({ mcpClient: "token:t1" });
    });

    it("refuses an organisation's API key that the store hands back, even though it names an organisation and a member", async () => {
        // The shape of a personal token (an organisation in its metadata, a person as its owner) on a key of the API's configuration.
        store.key = personalToken({ configId: "api", id: "k1" });

        await expect(mcpIdentity(env, mcpRequest())).resolves.toBeUndefined();
    });

    it("refuses an API key of the shape the API stores (the organisation as its owner)", async () => {
        store.key = apiKey();

        await expect(mcpIdentity(env, mcpRequest())).resolves.toBeUndefined();
    });

    it("refuses a token of a person who is no longer a member, a disabled one and an invalid one", async () => {
        store.key = personalToken();
        store.members = new Map();
        await expect(mcpIdentity(env, mcpRequest())).resolves.toBeUndefined();

        store.members = new Map([[`user_1|${ORG}`, "admin"]]);
        store.key = personalToken({ enabled: false });
        await expect(mcpIdentity(env, mcpRequest())).resolves.toBeUndefined();

        store.key = personalToken();
        store.valid = false;
        await expect(mcpIdentity(env, mcpRequest())).resolves.toBeUndefined();
    });

    it("is no identity with MCP off or off /mcp", async () => {
        store.key = personalToken();

        await expect(mcpIdentity({ ...env, MCP_ENABLED: "0" }, mcpRequest())).resolves.toBeUndefined();
        await expect(mcpIdentity(env, new Request("https://app.example/api/v1/sites", { headers: { "x-api-key": "personal-secret" } }))).resolves.toBeUndefined();
        expect(store.asked).toHaveLength(0);
    });
});
