import { readFileSync } from "node:fs";
import { join } from "node:path";

import { lunoraTest } from "@lunora/testing";
import { LunoraError } from "@lunora/errors";
import { afterEach, describe, expect, it } from "vitest";

import { api } from "../../lunora/_generated/api";
import { actionsRecipe, curlRecipe, waitScript } from "../../src/lib/api-recipes";
import * as apiAccess from "../../lunora/api-access";
import { getFindings, getRun, KEY_LIMIT, listSites, notFound, startRun } from "../../lunora/api/routes";
import { openApiDocument } from "../../lunora/api/openapi";
import { apiKeyScope } from "../../lunora/lib/api-key-scope";
import { API_ROUTES, apiAllows, PERMISSIONS } from "../../lunora/lib/permissions";
import * as runs from "../../lunora/runs";
import * as sites from "../../lunora/sites";
import schema from "../../lunora/schema";
import { internal as internalRefs } from "../support/internal-shim";

const ORG = "org_1";
const KEY = "key:abc";
const SCOPES = "read run";

interface FakeShard {
    runMutation: (reference: unknown, args: Record<string, unknown>) => Promise<unknown>;
    runQuery: (reference: unknown, args: Record<string, unknown>) => Promise<unknown>;
}

/** A request context as the router hands it to a handler: the identity of the key, the counter and the organisation's shard. */
const fakeCtx = (options: { identity?: Record<string, unknown> | null; allowed?: () => boolean; planAllowed?: boolean; shard?: Partial<FakeShard>; shardKeys?: string[] } = {}) => {
    const identity = options.identity === undefined ? { activeOrganizationId: ORG, apiClient: KEY, apiScopes: SCOPES, orgRole: "member", userId: "apikey:abc" } : options.identity;
    const taken: string[] = [];

    return {
        ctx: {
            auth: { getIdentity: async () => identity, userId: identity === null ? null : (identity["userId"] as string) },
            forShard: (shardKey: string) => {
                options.shardKeys?.push(shardKey);

                const shard = { runMutation: async () => undefined, runQuery: async () => undefined, ...options.shard };

                // Every route first asks whether the organisation's plan has the API.
                return { ...shard, runQuery: async (reference: unknown, args: Record<string, unknown>) => (reference === api.api_access.access ? { allowed: options.planAllowed ?? true } : shard.runQuery(reference, args)) };
            },
            runMutation: async (_reference: unknown, args: { key: string }) => {
                taken.push(args.key);

                return { allowed: options.allowed?.() ?? true, remaining: 1 };
            },
        } as never,
        taken,
    };
};

const get = (path: string, headers: Record<string, string> = {}): Request => new Request(`https://app.example${path}`, { headers });
const post = (path: string): Request => new Request(`https://app.example${path}`, { method: "POST" });
const errorOf = async (response: Response): Promise<{ code: string; message: string }> => ((await response.json()) as { error: { code: string; message: string } }).error;

describe("every route answers the same way without a valid key", () => {
    const routes: [string, (ctx: never) => Promise<Response>][] = [
        ["GET /sites", async (ctx) => listSites(ctx)],
        ["POST /sites/{id}/runs", async (ctx) => startRun(ctx, post("/api/v1/sites/s1/runs"))],
        ["GET /runs/{id}", async (ctx) => getRun(ctx, get("/api/v1/runs/r1"))],
        ["GET /runs/{id}/findings", async (ctx) => getFindings(ctx, get("/api/v1/runs/r1/findings"))],
    ];

    it.each(routes)("%s: no identity is 401 in the API's error shape, and nothing is asked of the shard", async (_name, call) => {
        const shardKeys: string[] = [];
        const { ctx, taken } = fakeCtx({ identity: null, shardKeys });
        const response = await call(ctx);

        expect(response.status).toBe(401);
        expect(response.headers.get("www-authenticate")).toContain("Bearer");
        expect(response.headers.get("content-type")).toContain("application/json");
        expect(await errorOf(response)).toMatchObject({ code: "unauthorized" });
        expect(shardKeys).toHaveLength(0);
        expect(taken).toHaveLength(0);
    });

    it.each(routes)("%s: an identity that is not an API key's (a web session) is 401 too", async (_name, call) => {
        const { ctx } = fakeCtx({ identity: { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" } });

        expect((await call(ctx)).status).toBe(401);
    });

    it.each(routes)("%s: past the key's limit is 429 with a retry time, in the same shape", async (_name, call) => {
        const shardKeys: string[] = [];
        const { ctx, taken } = fakeCtx({ allowed: () => false, shardKeys });
        const response = await call(ctx);

        expect(response.status).toBe(429);
        expect(response.headers.get("retry-after")).toBe("60");
        expect(await errorOf(response)).toMatchObject({ code: "rate_limited" });
        expect(taken).toStrictEqual([`api:${KEY}`]);
        // Refused before the plan is read or any function runs.
        expect(shardKeys).toHaveLength(0);
    });

    it.each(routes)("%s: a key of an organisation whose plan has no API is 402 in the API's shape, and nothing else is asked", async (_name, call) => {
        const asked: unknown[] = [];
        const { ctx } = fakeCtx({
            planAllowed: false,
            shard: {
                runMutation: async (reference) => (asked.push(reference), undefined),
                runQuery: async (reference) => (asked.push(reference), undefined),
            },
        });
        const response = await call(ctx);

        expect(response.status).toBe(402);
        expect(await errorOf(response)).toStrictEqual({ code: "plan_limit", message: "the API is part of the Pro and Agency plans", reason: "no_api" });
        expect(asked).toHaveLength(0);
    });

    it("counts per key: two keys of one organisation have a counter each", async () => {
        const first = fakeCtx();
        const second = fakeCtx({ identity: { activeOrganizationId: ORG, apiClient: "key:other", apiScopes: "read", orgRole: "member", userId: "apikey:other" } });

        await listSites(first.ctx);
        await listSites(second.ctx);

        expect([first.taken[0], second.taken[0]]).toStrictEqual(["api:key:abc", "api:key:other"]);
        expect(KEY_LIMIT).toBe(120);
    });

    it("answers an unknown path under /api/v1 as JSON", async () => {
        const response = notFound();

        expect(response.status).toBe(404);
        expect(await errorOf(response)).toMatchObject({ code: "not_found" });
    });
});

describe("a route calls only the key's own organisation's shard", () => {
    it("asks the shard of the identity's organisation, never one named in the request", async () => {
        const shardKeys: string[] = [];
        const { ctx } = fakeCtx({ shard: { runQuery: async () => ({ sites: [] }) }, shardKeys });

        await listSites(ctx);
        await startRun(fakeCtx({ shard: { runMutation: async () => "run_1" }, shardKeys }).ctx, post("/api/v1/sites/some-site-of-another-org/runs?organizationId=org_2"));

        expect(shardKeys.length).toBeGreaterThanOrEqual(2);
        expect(new Set(shardKeys)).toStrictEqual(new Set([ORG]));
    });
});

describe("POST /sites/{id}/runs", () => {
    it("starts a check and answers 202 with the run's id and where to read it", async () => {
        const started: Record<string, unknown>[] = [];
        const { ctx } = fakeCtx({ shard: { runMutation: async (reference, args) => (reference === api.runs.start ? (started.push(args), "run_9") : undefined) } });
        const response = await startRun(ctx, post("/api/v1/sites/site_1/runs"));
        const body = (await response.json()) as { runId: string; state: string; url: string };

        expect(response.status).toBe(202);
        expect(started).toStrictEqual([{ siteId: "site_1" }]);
        expect(body).toMatchObject({ runId: "run_9", state: "running" });
        expect(body.url).toMatch(/\/api\/v1\/runs\/run_9$/);
    });

    it("the month's allowance used up is a 402 with the reason `allowance`, and a plan without the API is told apart by `no_api`", async () => {
        const { ctx } = fakeCtx({
            shard: {
                runMutation: async () => {
                    throw new LunoraError("PLAN_LIMIT", "the plan allows 30 checks on request a month");
                },
            },
        });
        const response = await startRun(ctx, post("/api/v1/sites/site_1/runs"));

        expect(response.status).toBe(402);
        expect(await errorOf(response)).toStrictEqual({ code: "plan_limit", message: "the plan allows 30 checks on request a month", reason: "allowance" });
    });

    it.each([
        ["FORBIDDEN", 403, "forbidden"],
        ["NOT_FOUND", 404, "not_found"],
        ["CONFLICT", 409, "conflict"],
        ["UNPROCESSABLE", 422, "unprocessable"],
        ["RATE_LIMITED", 429, "rate_limited"],
    ])("a refusal %s is %i, with its message and nothing else", async (code, status, name) => {
        const { ctx } = fakeCtx({
            shard: {
                runMutation: async () => {
                    throw new LunoraError(code as never, "the reason");
                },
            },
        });
        const response = await startRun(ctx, post("/api/v1/sites/site_1/runs"));

        expect(response.status).toBe(status);
        expect(await errorOf(response)).toStrictEqual({ code: name, message: "the reason" });
    });

    it("an error that is not a refusal is a plain 500 without its text", async () => {
        const { ctx } = fakeCtx({
            shard: {
                runMutation: async () => {
                    throw new Error("D1 exploded at /secret/path");
                },
            },
        });
        const response = await startRun(ctx, post("/api/v1/sites/site_1/runs"));

        expect(response.status).toBe(500);
        expect(JSON.stringify(await response.json())).not.toContain("secret");
    });
});

describe("GET /runs/{id}", () => {
    const run = {
        _id: "run_1",
        counts: { high: 2, low: 0, medium: 1 },
        diff: { fixed: ["gone"], new: ["a", "b", "c"], unchanged: 4 },
        findings: [
            { key: "a", severity: "high" },
            { key: "b", severity: "high" },
            { key: "c", severity: "medium" },
            { key: "old", severity: "high" },
        ],
        partialReasons: ["x".repeat(900)],
        siteId: "site_1",
        startedAt: 1,
        state: "partial",
        trigger: "manual",
    };

    const shard = (statuses: { anchor: string; status: string }[], earlier: unknown[] = [{ _id: "run_0", startedAt: 0, state: "complete" }]): Partial<FakeShard> => ({
        runQuery: async (reference) => (reference === api.runs.get ? { report: null, run } : reference === api.findings.list ? statuses : reference === api.runs.list ? [run, ...earlier] : undefined),
    });

    it("answers the state, the counts, and the new findings by severity", async () => {
        const response = await getRun(fakeCtx({ shard: shard([]) }).ctx, get("/api/v1/runs/run_1"));
        const body = (await response.json()) as Record<string, unknown>;

        expect(response.status).toBe(200);
        expect(body).toMatchObject({ counts: { high: 2, low: 0, medium: 1 }, fixed: 1, id: "run_1", new: { high: 2, low: 0, medium: 1, total: 3 }, partial: true, siteId: "site_1", state: "partial" });
        // What was there before is not new: the old high finding is not counted.
        expect((body["new"] as { high: number }).high).toBe(2);
        expect((body["partialReasons"] as string[])[0]?.length).toBe(600);
    });

    it("says whether what is new is news: the first check of a site and the first after a change of the rules are baselines, as no alert is sent for them", async () => {
        const answer = async (earlier: unknown[], rulesChanged: boolean) => {
            const withRules = { ...run, diff: { ...run.diff, rulesChanged } };
            const ctx = fakeCtx({ shard: { runQuery: async (reference) => (reference === api.runs.get ? { report: null, run: withRules } : reference === api.findings.list ? [] : reference === api.runs.list ? [withRules, ...earlier] : undefined) } }).ctx;

            return (await (await getRun(ctx, get("/api/v1/runs/run_1"))).json()) as { baseline: boolean; firstRun: boolean; rulesChanged: boolean };
        };

        expect(await answer([], false)).toMatchObject({ baseline: true, firstRun: true, rulesChanged: false });
        expect(await answer([{ _id: "run_0", startedAt: 0, state: "complete" }], false)).toMatchObject({ baseline: false, firstRun: false });
        expect(await answer([{ _id: "run_0", startedAt: 0, state: "complete" }], true)).toMatchObject({ baseline: true, firstRun: false, rulesChanged: true });
        // An earlier check that failed gave nothing to compare with; one that is still running neither.
        expect(await answer([{ _id: "run_0", startedAt: 0, state: "failed" }], false)).toMatchObject({ baseline: true, firstRun: true });
        // A history that fills the whole answer may hide an older check: not called the first.
        expect(await answer(Array.from({ length: 30 }, (_, index) => ({ _id: `r${index}`, startedAt: 10 + index, state: "complete" })), false)).toMatchObject({ firstRun: false });
    });

    it("an id with a stray percent sign is a 400, not a crash", async () => {
        for (const call of [() => getRun(fakeCtx().ctx, get("/api/v1/runs/%E0%A4%A")), () => getFindings(fakeCtx().ctx, get("/api/v1/runs/%zz/findings")), () => startRun(fakeCtx().ctx, post("/api/v1/sites/%/runs"))]) {
            // eslint-disable-next-line no-await-in-loop -- three cases, one after another
            const response = await call();

            expect(response.status).toBe(400);
            // eslint-disable-next-line no-await-in-loop -- three cases, one after another
            expect(await errorOf(response)).toMatchObject({ code: "validation_error" });
        }
    });

    it("leaves out a new finding the team marked ignored or a false positive, as an alert does", async () => {
        const response = await getRun(fakeCtx({ shard: shard([{ anchor: "a", status: "ignored" }, { anchor: "c", status: "false-positive" }, { anchor: "b", status: "fixed" }]) }).ctx, get("/api/v1/runs/run_1"));

        expect(((await response.json()) as { new: unknown }).new).toStrictEqual({ high: 1, low: 0, medium: 0, total: 1 });
    });

    it("a run of another organisation is 404, as the shard says", async () => {
        const { ctx } = fakeCtx({
            shard: {
                runQuery: async () => {
                    throw new LunoraError("NOT_FOUND", "run not found");
                },
            },
        });

        expect((await getRun(ctx, get("/api/v1/runs/someone-elses"))).status).toBe(404);
    });
});

describe("GET /runs/{id}/findings", () => {
    it("answers CSV for `Accept: text/csv` and for `?format=csv`, and JSON otherwise", async () => {
        const csvShard: Partial<FakeShard> = { runQuery: async (reference) => (reference === api.runs.exportCsv ? { csv: "a;b\n1;2\n", filename: "kunde-2026-12-06.csv" } : undefined) };

        for (const request of [get("/api/v1/runs/r1/findings", { accept: "text/csv" }), get("/api/v1/runs/r1/findings?format=csv")]) {
            // eslint-disable-next-line no-await-in-loop -- two cases, one after another
            const response = await getFindings(fakeCtx({ shard: csvShard }).ctx, request);

            expect(response.status).toBe(200);
            expect(response.headers.get("content-type")).toContain("text/csv");
            expect(response.headers.get("content-disposition")).toContain("kunde-2026-12-06.csv");
            // eslint-disable-next-line no-await-in-loop -- two cases, one after another
            expect(await response.text()).toBe("a;b\n1;2\n");
        }
    });

    it("the CSV of a plan without the export is 402", async () => {
        const { ctx } = fakeCtx({
            shard: {
                runQuery: async () => {
                    throw new LunoraError("PLAN_LIMIT", "report export is part of the Pro and Agency plans");
                },
            },
        });

        const response = await getFindings(ctx, get("/api/v1/runs/r1/findings", { accept: "text/csv" }));

        expect(response.status).toBe(402);
        // Not the allowance and not the missing API: a client that passes on `allowance` must fail on this one.
        expect(await errorOf(response)).toStrictEqual({ code: "plan_limit", message: "report export is part of the Pro and Agency plans" });
    });

    it("a run with no report yet is 404", async () => {
        const { ctx } = fakeCtx({ shard: { runQuery: async (reference) => (reference === api.runs.get ? { report: null, run: { _id: "r1", siteId: "s1" } } : []) } });

        expect((await getFindings(ctx, get("/api/v1/runs/r1/findings"))).status).toBe(404);
    });
});

describe("what a key may do (the real functions, with the key's identity)", () => {
    let current: ReturnType<typeof lunoraTest> | undefined;

    afterEach(() => {
        current?.close();
    });

    const harness = (apiScopes: string) =>
        lunoraTest(schema, {
            env: { APP_BASE_URL: "https://app.example", BETTER_AUTH_SECRET: "test-secret" },
            functions: {
                "activity:recordSystem": (internalRefs as never as { activity: { recordSystem: unknown } }).activity.recordSystem,
            } as never,
            shardKey: ORG,
        }).withIdentity({ activeOrganizationId: ORG, apiClient: KEY, apiScopes, orgRole: "member", userId: "apikey:abc" });

    it("a read key reads sites and runs and cannot start a check, make a site or touch another organisation", async () => {
        const t = (current = harness("read"));

        await expect(t.query(sites.list, {})).resolves.toBeDefined();
        await expect(t.mutation(runs.start, { siteId: "nope" as never })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.mutation(sites.create, { address: "x.example.de", cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity({ activeOrganizationId: "org_2", apiClient: KEY, apiScopes: "read", orgRole: "member", userId: "apikey:abc" }).query(sites.list, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("a run key may start a check, and nothing that changes a site", async () => {
        const t = (current = harness("read run"));

        // The site does not exist: the refusal is NOT_FOUND, which only the action's own check can give.
        await expect(t.mutation(runs.start, { siteId: "nope" as never })).rejects.toMatchObject({ code: expect.stringMatching(/NOT_FOUND|VALIDATION/) });
        await expect(t.mutation(sites.create, { address: "x.example.de", cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("whether the plan has the API (the real queries)", () => {
    let current: ReturnType<typeof lunoraTest> | undefined;

    afterEach(() => {
        current?.close();
    });

    const harness = () =>
        lunoraTest(schema, { env: { BETTER_AUTH_SECRET: "test-secret" }, shardKey: ORG }).withIdentity({ activeOrganizationId: ORG, apiClient: KEY, apiScopes: "read", orgRole: "member", userId: "apikey:abc" });

    const askedWith = async (plan: string, trialEndsAt?: number) => {
        const t = (current = harness());

        await t.run((ctx) => ctx.db.insert("org_settings", { organizationId: ORG, plan, planAsOf: 1, ...(trialEndsAt === undefined ? {} : { trialEndsAt }) }));

        return { access: (await t.query(apiAccess.access, {})).allowed, internal: await t.run((ctx) => ctx.runQuery(apiAccess.allowed, { organizationId: ORG })) };
    };

    it("is true for Pro and Agency, false for Free, and true for a Free organisation while its trial runs", async () => {
        expect(await askedWith("free")).toStrictEqual({ access: false, internal: false });
        current?.close();
        expect(await askedWith("pro")).toStrictEqual({ access: true, internal: true });
        current?.close();
        expect(await askedWith("agency")).toStrictEqual({ access: true, internal: true });
        current?.close();
        expect(await askedWith("free", Date.now() + 86_400_000)).toStrictEqual({ access: true, internal: true });
        current?.close();
        expect(await askedWith("free", Date.now() - 1000)).toStrictEqual({ access: false, internal: false });
    });

    it("an upgrade makes it true again for the same organisation", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "free" }));
        expect((await t.query(apiAccess.access, {})).allowed).toBe(false);
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "pro" }));
        expect((await t.query(apiAccess.access, {})).allowed).toBe(true);
    });

    it("is refused to a caller with no role in the organisation", async () => {
        const t = (current = harness());

        await expect(t.withIdentity({ activeOrganizationId: ORG, orgRole: "stranger", userId: "u9" }).query(apiAccess.access, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the scope a stored key grants", () => {
    it.each([
        [{ lanthariApi: ["read", "run"] }, "run"],
        [JSON.stringify({ lanthariApi: ["read", "run"] }), "run"],
        [{ lanthariApi: ["read"] }, "read"],
        [{ lanthari: ["read", "write"] }, "read"],
        [null, "read"],
        ["not json", "read"],
        [undefined, "read"],
    ])("%j is %s", (permissions, scope) => {
        expect(apiKeyScope({ permissions })).toBe(scope);
    });

    it("maps a scope to the actions it allows", () => {
        expect(apiAllows("read", "runs.read")).toBe(true);
        expect(apiAllows("read", "runs.export")).toBe(true);
        expect(apiAllows("read", "runs.start")).toBe(false);
        expect(apiAllows("read run", "runs.start")).toBe(true);
        expect(apiAllows("run", "runs.read")).toBe(false);
        expect(apiAllows("read run", "sites.create")).toBe(false);
        expect(apiAllows("read run", "findings.triage")).toBe(false);
        expect(apiAllows("read run", "api.keys")).toBe(false);
        expect(apiAllows("", "runs.read")).toBe(false);
    });
});

describe("the route list is the one source", () => {
    const source = readFileSync(join(__dirname, "../../lunora/http.ts"), "utf8");

    it("every route names an action of the matrix, and one a key's scope allows", () => {
        for (const route of API_ROUTES) {
            expect(Object.keys(PERMISSIONS), route.path).toContain(route.action);
            expect(apiAllows(route.scope === "run" ? "read run" : "read", route.action), `${route.method} ${route.path}`).toBe(true);
            // A read key must not reach a route that needs the run scope.
            expect(apiAllows("read", route.action), `${route.method} ${route.path}`).toBe(route.scope === "read");
        }
    });

    it("every route is registered in the router, and no other /api/v1 route is", () => {
        const registered = [...source.matchAll(/app\.(get|post)\("(\/api\/v1\/[^"]+)"/g)].map((match) => `${match[1]!.toUpperCase()} ${match[2]!.replaceAll(/:(\w+)/g, "{$1}")}`).filter((entry) => !entry.endsWith("openapi.json"));

        expect(registered.sort()).toStrictEqual(API_ROUTES.map((route) => `${route.method} ${route.path}`).sort());
    });

    it("the OpenAPI document describes exactly those routes, each with the key and the error answers", () => {
        const document = openApiDocument() as { components: { securitySchemes: Record<string, unknown> }; openapi: string; paths: Record<string, Record<string, { responses: Record<string, unknown>; security: unknown[] }>> };
        const described = Object.entries(document.paths).flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`));

        expect(document.openapi).toMatch(/^3\./);
        expect(described.sort()).toStrictEqual(API_ROUTES.map((route) => `${route.method} ${route.path}`).sort());
        expect(document.components.securitySchemes["bearerAuth"]).toMatchObject({ scheme: "bearer", type: "http" });

        for (const methods of Object.values(document.paths)) {
            for (const operation of Object.values(methods)) {
                expect(Object.keys(operation.responses)).toEqual(expect.arrayContaining(["401", "402", "429"]));
                expect(operation.security).toStrictEqual([{ bearerAuth: [] }]);
            }
        }
    });
});

describe("the docs show the recipes the settings page shows", () => {
    const docs = readFileSync(join(__dirname, "../../docs/api.md"), "utf8");

    it("docs/api.md carries the curl recipe and the GitHub Actions job as the page builds them", () => {
        expect(docs).toContain(curlRecipe("https://<your-address>"));
        expect(docs).toContain(actionsRecipe("https://<your-address>"));
    });

    it("the job's script waits, and fails on a failed check and on a new high finding", () => {
        const script = waitScript();

        expect(script).toContain("set -euo pipefail");
        expect(script).toContain('[ "$state" = running ] || break');
        expect(script).toContain('"$state" = failed');
        expect(script).toContain(".new.high");
        expect(script).toContain(".baseline");
        expect(script).toContain(".error.reason");
    });

    it("the OpenAPI document names the `reason` of a 402 on the error schema and on the route that starts a check", () => {
        const document = openApiDocument() as {
            components: { schemas: { Error: { properties: { error: { properties: { reason: { enum: string[] } } } } } } };
            paths: Record<string, Record<string, { responses: Record<string, { description: string }> }>>;
        };

        expect(document.components.schemas.Error.properties.error.properties.reason.enum).toStrictEqual(["no_api", "allowance"]);
        expect(document.paths["/api/v1/sites/{id}/runs"]?.["post"]?.responses["402"]?.description).toContain("`allowance`");
        expect(document.paths["/api/v1/sites"]?.["get"]?.responses["402"]?.description).toContain("`no_api`");
    });

    it("docs/api.md documents the `reason` of a 402", () => {
        expect(docs).toContain("`error.reason`");
        expect(docs).toContain("`no_api`");
        expect(docs).toContain("`allowance`");
    });
});
