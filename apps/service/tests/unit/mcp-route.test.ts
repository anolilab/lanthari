import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../lunora/_generated/api";
import { AGENT_LIMITS } from "../../lunora/lib/agent-limits";
import { mcpRequest } from "../../lunora/mcp/route";

const LIMIT = AGENT_LIMITS.tokenRequestsPerMinute;
const ENV = { BETTER_AUTH_URL: "https://app.example" };
const TOKEN = "lnth_personal_secret_value";
const PERSON = "user_secret_1";

type Identity = Record<string, unknown> | null;

const personal = (userId = PERSON): Identity => ({ activeOrganizationId: "org_1", mcpClient: "token:k1", mcpScopes: "lanthari:read", orgId: "org_1", orgRole: "owner", userId });
const oauth = (userId = PERSON): Identity => ({ ...personal(userId), mcpClient: "oauth:client_1" });
const apiKey: Identity = { activeOrganizationId: "org_1", apiClient: "key:abc", apiScopes: "read run", orgId: "org_1", orgRole: "member", userId: "apikey:abc" };

/** The `/mcp` handler with the identity the resolver gave the request, a counter that behaves like `abuse.take`, and a shard that records what the tools ask of it. */
const harness = () => {
    const counters = new Map<string, number>();
    const shardAsked: string[] = [];
    const queries: unknown[] = [];
    const counted: string[] = [];
    const toolCalls: unknown[] = [];
    const held: Promise<unknown>[] = [];
    /** What the count of a tool call answers; a test replaces it with a failure or with silence. */
    const count = { toolCall: async (): Promise<null> => null };
    const ctxOf = (identity: Identity) =>
        ({
            auth: { getIdentity: async () => identity, userId: identity === null ? null : (identity["userId"] as string) },
            forShard: (shardKey: string) => {
                shardAsked.push(shardKey);

                return {
                    runQuery: async (reference: unknown) => {
                        queries.push(reference);

                        return { sites: [] };
                    },
                };
            },
            // A fixed-window counter like `abuse.take`: refused once `limit` requests were counted for the key.
            runMutation: async (_reference: unknown, args: { key: string; limit: number; metric?: string; tool?: string }) => {
                if (args.tool !== undefined) {
                    toolCalls.push(args);

                    return count.toolCall();
                }

                if (args.metric !== undefined) {
                    counted.push(args.metric);

                    return null;
                }

                const used = counters.get(args.key) ?? 0;

                if (used >= args.limit) {
                    return { allowed: false, remaining: 0 };
                }

                counters.set(args.key, used + 1);

                return { allowed: true, remaining: args.limit - used - 1 };
            },
            waitUntil: (promise: Promise<unknown>) => {
                held.push(promise);
            },
        }) as never;

    return { count, counted, counters, ctxOf, held, queries, shardAsked, toolCalls };
};

const call = (headers: Record<string, string> = { "x-api-key": TOKEN }, name = "list_sites"): Request =>
    new Request("https://app.example/mcp", {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/call", params: { arguments: {}, name } }),
        headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...headers },
        method: "POST",
    });

describe("the /mcp route and the per-person limit", () => {
    it("lets a personal token through up to the limit and answers 429 with retry-after from the next request on", async () => {
        const { counted, ctxOf, queries } = harness();
        const ctx = ctxOf(personal());

        for (let count = 1; count <= LIMIT; count += 1) {
            expect((await mcpRequest(ctx, call(), ENV)).status, `request ${String(count)}`).toBe(200);
        }

        expect(queries).toHaveLength(LIMIT);
        expect(counted).toEqual([]);

        for (let extra = 0; extra < 3; extra += 1) {
            const refused = await mcpRequest(ctx, call(), ENV);
            const body = await refused.text();

            expect(refused.status).toBe(429);
            expect(refused.headers.get("retry-after")).toBe("60");
            expect(JSON.parse(body)).toStrictEqual({ error: "rate_limited" });
            expect(body + JSON.stringify([...refused.headers])).not.toContain(TOKEN);
            expect(body + JSON.stringify([...refused.headers])).not.toContain(PERSON);
        }

        expect(counted).toEqual(["assistant_rate_limited", "assistant_rate_limited", "assistant_rate_limited"]);
    });

    it("refuses an over-limit request before any tool is built or run", async () => {
        const { ctxOf, queries, shardAsked } = harness();
        const ctx = ctxOf(personal());

        for (let count = 0; count < LIMIT; count += 1) {
            await mcpRequest(ctx, call(), ENV);
        }

        const asked = shardAsked.length;
        const queried = queries.length;

        expect((await mcpRequest(ctx, call(), ENV)).status).toBe(429);
        expect(shardAsked).toHaveLength(asked);
        expect(queries).toHaveLength(queried);
        expect(queries.every((reference) => reference === api.sites.list)).toBe(true);
    });

    it("answers 401 to a request with no valid credential, however many come, and counts none of them against a person", async () => {
        const { counters, ctxOf, shardAsked } = harness();
        const anonymous = ctxOf(null);

        for (let count = 0; count < LIMIT + 5; count += 1) {
            const answer = await mcpRequest(anonymous, call({ "x-api-key": "revoked-or-invalid" }), ENV);

            expect(answer.status).toBe(401);
            expect(answer.headers.get("www-authenticate")).toContain("resource_metadata");
            expect(answer.headers.get("retry-after")).toBeNull();
        }

        expect(counters.size).toBe(0);
        expect(shardAsked).toHaveLength(0);

        // The person's own budget is whole afterwards.
        expect((await mcpRequest(ctxOf(personal()), call(), ENV)).status).toBe(200);
    });

    it("counts each person apart: one over the limit does not limit another", async () => {
        const { ctxOf } = harness();
        const first = ctxOf(personal("user_a"));
        const second = ctxOf(personal("user_b"));

        for (let count = 0; count < LIMIT; count += 1) {
            await mcpRequest(first, call(), ENV);
        }

        expect((await mcpRequest(first, call(), ENV)).status).toBe(429);
        expect((await mcpRequest(second, call(), ENV)).status).toBe(200);
    });

    it("counts a person's personal tokens and OAuth connections together, in one counter of the person", async () => {
        const { counters, ctxOf } = harness();

        for (let count = 0; count < LIMIT / 2; count += 1) {
            await mcpRequest(ctxOf(personal()), call(), ENV);
            await mcpRequest(ctxOf(oauth()), call({ authorization: "Bearer access-token" }), ENV); // secret-scanner:allow -- a made-up bearer value for the test, no credential.
        }

        expect([...counters]).toStrictEqual([[`mcp:${PERSON}`, LIMIT]]);
        expect((await mcpRequest(ctxOf(oauth()), call({ authorization: "Bearer access-token" }), ENV)).status).toBe(429); // secret-scanner:allow -- a made-up bearer value for the test, no credential.
        expect((await mcpRequest(ctxOf(personal()), call(), ENV)).status).toBe(429);
    });

    it("does not take an organisation's API key for a credential here, and counts nothing for it", async () => {
        const { counters, ctxOf } = harness();
        const answer = await mcpRequest(ctxOf(apiKey), call({ authorization: "Bearer lnth_key" }), ENV); // secret-scanner:allow -- a made-up bearer value for the test, no credential.

        expect(answer.status).toBe(401);
        expect(counters.size).toBe(0);
    });

    it("answers 404 while the server is off", async () => {
        const { counters, ctxOf } = harness();

        expect((await mcpRequest(ctxOf(personal()), call(), { ...ENV, MCP_ENABLED: "0" })).status).toBe(404);
        expect(counters.size).toBe(0);
    });
});

describe("the count of a tool call", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("tells the tool, the outcome and the duration, and nothing about the caller", async () => {
        const { ctxOf, held, toolCalls } = harness();
        const ctx = ctxOf(personal());

        await mcpRequest(ctx, call(), ENV);
        await mcpRequest(ctx, call(undefined, "a_name_the_caller_chose"), ENV);
        await Promise.all(held);

        expect(toolCalls).toStrictEqual([
            { durationMs: expect.any(Number), ok: true, tool: "list_sites" },
            { durationMs: expect.any(Number), ok: false, tool: "unknown" },
        ]);
        // Held by the request, so the runtime does not cancel it once the answer is sent.
        expect(held).toHaveLength(2);
    });

    it("never fails the call when it fails", async () => {
        const warn = vi.spyOn(console, "warn").mockReturnValue();
        const { count, ctxOf, held } = harness();

        count.toolCall = async () => Promise.reject(Object.assign(new Error("secret"), { code: "UNAVAILABLE" }));

        expect((await mcpRequest(ctxOf(personal()), call(), ENV)).status).toBe(200);
        await expect(Promise.all(held)).resolves.toEqual([undefined]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ event: "metrics.count_failed", code: "UNAVAILABLE", metric: "assistant_call_list_sites" }));
    });

    it("never delays the call: the answer is there while the count is still open", async () => {
        const { count, ctxOf, held } = harness();
        let finish = (_value: null): void => undefined;

        count.toolCall = async () =>
            new Promise<null>((resolve) => {
                finish = resolve;
            });

        expect((await mcpRequest(ctxOf(personal()), call(), ENV)).status).toBe(200);
        expect(held).toHaveLength(1);

        finish(null);
        await Promise.all(held);
    });
});
