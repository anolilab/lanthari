import { describe, expect, it } from "vitest";

import { addMember, BASE, createOrganization, rpc, serverUp, signIn } from "./harness";
import type { Session } from "./harness";
import { report } from "../support/report";

/**
 * The HTTP API through the real dev worker: a key is made as a person makes it, then used as a pipeline would, over HTTP, with no
 * session. Needs the stack (`pnpm service:dev`, or an own one with `LANTHARI_URL`). The test that starts a real check on the live target
 * is in `api-live-target.test.ts`, which the offline run leaves out.
 */
const up = await serverUp();

const base = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }] });
const next = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }, { observation: "Neu `https://api.example.de/`", ruleId: "fresh-high", severity: "high" }] });

const call = async (path: string, key: string | undefined, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Response> =>
    fetch(`${BASE}${path}`, { ...init, headers: { ...(key === undefined ? {} : { authorization: `Bearer ${key}` }), ...init.headers } });

const errorOf = async (response: Response): Promise<{ code: string; message: string }> => ((await response.json()) as { error: { code: string; message: string } }).error;

interface Seeded {
    /** The site's first check, which has nothing before it to compare with. */
    firstRunId: string;
    organizationId: string;
    owner: Session;
    /** The latest check, which found one new high finding. */
    runId: string;
    siteId: string;
}

/** A signed-in owner of an organisation with one verified site and a run that found one new high finding. */
const seed = async (email: string, name: string, address: string): Promise<Seeded> => {
    const owner = await signIn(email, name);
    const organizationId = await createOrganization(owner, name);
    const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address, name: `${name} Site`, recipients: [], reports: [JSON.stringify(base), JSON.stringify(next)], verified: true }] }, organizationId);

    expect(seeded.ok, seeded.message).toBe(true);

    const listed = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
    const siteId = listed.value?.sites[0]?.site._id as string;
    const runs = await rpc<{ _id: string }[]>(owner, "runs:list", { siteId }, organizationId);

    return { firstRunId: runs.value?.at(-1)?._id as string, organizationId, owner, runId: runs.value?.[0]?._id as string, siteId };
};

const makeKey = async (owner: Session, organizationId: string, scope: "read" | "run", name = "CI", days: 0 | 90 | 365 = 0): Promise<{ id: string; key: string }> => {
    const created = await rpc<{ id: string; key: string }>(owner, "api_keys:create", { days, name, scope }, organizationId);

    expect(created.ok, created.message).toBe(true);

    return created.value as { id: string; key: string };
};

describe.skipIf(!up)("the HTTP API through the real dev worker", () => {
    it("answers without a valid key in its own error shape, whatever the route, and accepts neither a personal token nor a session", async () => {
        const mine = await seed("it-api-a@example.com", "Api Agentur", "api.example.de");
        const routes: [string, string][] = [
            ["GET", "/api/v1/sites"],
            ["GET", `/api/v1/runs/${mine.runId}`],
            ["GET", `/api/v1/runs/${mine.runId}/findings`],
            ["POST", `/api/v1/sites/${mine.siteId}/runs`],
        ];
        // A personal token of the MCP server, when the server is on: it is not an API key either.
        const personal = await rpc<{ key: string }>(mine.owner, "tokens:create", { days: 30, name: "mcp", write: true }, mine.organizationId);
        const mcpOn = personal.ok;

        for (const [method, path] of routes) {
            // eslint-disable-next-line no-await-in-loop -- a few routes, one after another
            for (const key of [undefined, "lnth_not-a-key", ...(mcpOn ? [personal.value?.key] : [])]) {
                // eslint-disable-next-line no-await-in-loop -- a few cases, one after another
                const response = await call(path, key, { method });

                expect(response.status, `${method} ${path} with ${key === undefined ? "no key" : key.slice(0, 8)}`).toBe(401);
                expect(response.headers.get("content-type")).toContain("application/json");
                // eslint-disable-next-line no-await-in-loop -- a few cases, one after another
                expect(await errorOf(response)).toMatchObject({ code: "unauthorized" });
            }

            // A signed-in browser session is no key either. (A POST with a cookie and no `Origin` is refused earlier still, by the platform's own cross-site check.)
            // eslint-disable-next-line no-await-in-loop -- a few routes, one after another
            const session = await call(path, undefined, { headers: { cookie: mine.owner.cookie }, method });

            expect(method === "POST" ? [401, 403] : [401], `${method} ${path} with a session`).toContain(session.status);
        }

        // And an API key is not a personal token: the MCP server does not take it.
        const key = await makeKey(mine.owner, mine.organizationId, "run");
        const mcp = await fetch(`${BASE}/mcp`, { body: "{}", headers: { "content-type": "application/json", "x-api-key": key.key }, method: "POST" });

        // Off, the MCP server answers nothing at all; on, it answers 401.
        expect(mcpOn ? 401 : 404).toBe(mcp.status);
    }, 120_000);

    it("reads sites, a run and its findings with a read key, as JSON and as CSV, and cannot start a check", async () => {
        const mine = await seed("it-api-b@example.com", "Api Zwei", "apizwei.example.de");
        const { key } = await makeKey(mine.owner, mine.organizationId, "read");

        expect(key.startsWith("lnth_")).toBe(true);

        const sites = await call("/api/v1/sites", key);
        const listed = (await sites.json()) as { sites: { address: string; id: string; verified: boolean }[] };

        expect(sites.status).toBe(200);
        expect(listed.sites).toHaveLength(1);
        expect(listed.sites[0]).toMatchObject({ id: mine.siteId, verified: true });

        const run = await call(`/api/v1/runs/${mine.runId}`, key);
        const state = (await run.json()) as { new: { high: number; total: number }; siteId: string; state: string };

        expect(run.status).toBe(200);
        expect(state).toMatchObject({ baseline: false, firstRun: false, new: { high: 1, total: 1 }, siteId: mine.siteId });
        expect(state.state).toMatch(/^(complete|partial)$/);

        // The site's first check is a baseline: what it found is not news, and no alert is sent for it.
        expect(await (await call(`/api/v1/runs/${mine.firstRunId}`, key)).json()).toMatchObject({ baseline: true, firstRun: true });

        const findings = await call(`/api/v1/runs/${mine.runId}/findings`, key);
        const body = (await findings.json()) as { findings: { ruleId: string; severity: string }[]; nextCursor: string | null };

        expect(findings.status).toBe(200);
        expect(body.findings.map((finding) => finding.ruleId)).toContain("fresh-high");
        expect(body.nextCursor).toBeNull();

        const csv = await call(`/api/v1/runs/${mine.runId}/findings`, key, { headers: { accept: "text/csv" } });

        expect(csv.status).toBe(200);
        expect(csv.headers.get("content-type")).toContain("text/csv");
        expect(await csv.text()).toContain("fresh-high");

        // The key reads; starting a check needs the run scope.
        const start = await call(`/api/v1/sites/${mine.siteId}/runs`, key, { method: "POST" });

        expect(start.status).toBe(403);
        expect(await errorOf(start)).toMatchObject({ code: "forbidden" });
        // Nor does it reach the rest of the app: its identity is only valid on /api/v1.
        const rpcCall = await fetch(`${BASE}/_lunora/rpc`, { body: JSON.stringify({ args: {}, functionPath: "sites:list", shardKey: mine.organizationId }), headers: { authorization: `Bearer ${key}`, "content-type": "application/json", origin: BASE }, method: "POST" });

        expect(((await rpcCall.json()) as { error?: unknown }).error).toBeDefined();
    }, 120_000);

    it("keeps one organisation's key out of another's: a site, a run and its findings of someone else are 404", async () => {
        const mine = await seed("it-api-c@example.com", "Api Drei", "apidrei.example.de");
        const theirs = await seed("it-api-d@example.com", "Api Vier", "apivier.example.de");
        const { key } = await makeKey(mine.owner, mine.organizationId, "run");

        for (const [method, path] of [
            ["POST", `/api/v1/sites/${theirs.siteId}/runs`],
            ["GET", `/api/v1/runs/${theirs.runId}`],
            ["GET", `/api/v1/runs/${theirs.runId}/findings`],
        ] as const) {
            // eslint-disable-next-line no-await-in-loop -- a few routes, one after another
            const response = await call(path, key, { method });

            expect(response.status, `${method} ${path}`).toBe(404);
        }

        const sites = (await (await call("/api/v1/sites", key)).json()) as { sites: { id: string }[] };

        expect(sites.sites.map((site) => site.id)).toStrictEqual([mine.siteId]);
    }, 120_000);

    it("revokes at once, lists a key by its start and last use, and writes the feed", async () => {
        const mine = await seed("it-api-e@example.com", "Api Fuenf", "apifuenf.example.de");
        const { id, key } = await makeKey(mine.owner, mine.organizationId, "read", "Pipeline");

        expect((await call("/api/v1/sites", key)).status).toBe(200);

        const listed = await rpc<{ id: string; lastUsedAt: number | null; name: string; scope: string; start: string | null }[]>(mine.owner, "api_keys:list", {}, mine.organizationId);
        const row = listed.value?.find((entry) => entry.id === id);

        expect(row).toMatchObject({ name: "Pipeline", scope: "read" });
        expect(row?.start).toBe(key.slice(0, row?.start?.length ?? 0));
        expect(row?.lastUsedAt).not.toBeNull();
        // The list never carries the key itself.
        expect(JSON.stringify(listed.value)).not.toContain(key);

        expect((await rpc(mine.owner, "api_keys:revoke", { id }, mine.organizationId)).ok).toBe(true);
        expect((await call("/api/v1/sites", key)).status).toBe(401);
        expect((await rpc<unknown[]>(mine.owner, "api_keys:list", {}, mine.organizationId)).value).toHaveLength(0);

        const feed = await rpc<{ entries: { action: string }[] }>(mine.owner, "activity:forOrganization", {}, mine.organizationId);

        expect(feed.value?.entries.map((entry) => entry.action)).toEqual(expect.arrayContaining(["api.key_created", "api.key_revoked"]));
    }, 120_000);

    it("deletes an organisation's keys with the organisation", async () => {
        const mine = await seed("it-api-h@example.com", "Api Acht", "apiacht.example.de");
        const { key } = await makeKey(mine.owner, mine.organizationId, "read");

        expect((await call("/api/v1/sites", key)).status).toBe(200);

        // Making another organisation deletes the owner's earlier ones (the harness keeps an owner's count low).
        await createOrganization(mine.owner, "Api Acht Neu");

        expect((await call("/api/v1/sites", key)).status).toBe(401);
    }, 120_000);

    it("expires a key after the days it was made for, and not before", async () => {
        const mine = await seed("it-api-i@example.com", "Api Neun", "apineun.example.de");

        await makeKey(mine.owner, mine.organizationId, "read", "ninety", 90);
        await makeKey(mine.owner, mine.organizationId, "read", "forever", 0);

        const listed = await rpc<{ expiresAt: number | null; name: string }[]>(mine.owner, "api_keys:list", {}, mine.organizationId);
        const ninety = listed.value?.find((row) => row.name === "ninety");
        const day = 86_400_000;

        expect(ninety?.expiresAt).not.toBeNull();
        expect(Math.abs((ninety?.expiresAt ?? 0) - (Date.now() + 90 * day))).toBeLessThan(2 * day);
        expect(listed.value?.find((row) => row.name === "forever")?.expiresAt).toBeNull();
    }, 120_000);

    it("is part of Pro and Agency: a Free organisation cannot make a key, and a key whose organisation drops below Pro answers 402 until it is back", async () => {
        const mine = await seed("it-api-k@example.com", "Api Elf", "apielf.example.de");
        const { id, key } = await makeKey(mine.owner, mine.organizationId, "run");
        const routes: [string, string][] = [
            ["GET", "/api/v1/sites"],
            ["GET", `/api/v1/runs/${mine.runId}`],
            ["GET", `/api/v1/runs/${mine.runId}/findings`],
            ["POST", `/api/v1/sites/${mine.siteId}/runs`],
        ];
        const setPlan = async (plan: "free" | "pro"): Promise<void> => {
            expect((await rpc(mine.owner, "dev:seedDemo", { plan, sites: [] }, mine.organizationId)).ok).toBe(true);
        };

        expect((await call("/api/v1/sites", key)).status).toBe(200);

        // Down to Free: the keys are kept, and every route answers 402 in the API's shape.
        await setPlan("free");

        for (const [method, path] of routes) {
            // eslint-disable-next-line no-await-in-loop -- a few routes, one after another
            const response = await call(path, key, { method });

            expect(response.status, `${method} ${path}`).toBe(402);
            // eslint-disable-next-line no-await-in-loop -- a few routes, one after another
            expect(await errorOf(response)).toMatchObject({ code: "plan_limit" });
        }

        // A Free organisation cannot make a new key, and still sees and can revoke the ones it has.
        expect((await rpc(mine.owner, "api_keys:create", { days: 0, name: "new", scope: "read" }, mine.organizationId)).code).toBe("PLAN_LIMIT");
        expect((await rpc<{ id: string }[]>(mine.owner, "api_keys:list", {}, mine.organizationId)).value?.map((row) => row.id)).toContain(id);

        // Up to Pro: the same key works again, as it was never deleted.
        await setPlan("pro");
        expect((await call("/api/v1/sites", key)).status).toBe(200);
        expect((await rpc(mine.owner, "api_keys:create", { days: 0, name: "again", scope: "read" }, mine.organizationId)).ok).toBe(true);
    }, 120_000);

    it("lets an admin make, list and revoke keys as well, through the plugin's own organisation check", async () => {
        const mine = await seed("it-api-j@example.com", "Api Zehn", "apizehn.example.de");
        const admin = await signIn("it-api-admin@example.com", "Api admin");

        await addMember(mine.organizationId, admin, "admin");

        const made = await rpc<{ id: string; key: string }>(admin, "api_keys:create", { days: 0, name: "by admin", scope: "run" }, mine.organizationId);

        expect(made.ok, made.message).toBe(true);
        expect((await call("/api/v1/sites", made.value?.key)).status).toBe(200);
        expect((await rpc<{ id: string }[]>(admin, "api_keys:list", {}, mine.organizationId)).value?.map((row) => row.id)).toContain(made.value?.id);
        expect((await rpc(admin, "api_keys:revoke", { id: made.value?.id }, mine.organizationId)).ok).toBe(true);
        expect((await call("/api/v1/sites", made.value?.key)).status).toBe(401);
    }, 120_000);

    it("lets only owners and admins make, list and revoke keys", async () => {
        const mine = await seed("it-api-f@example.com", "Api Sechs", "apisechs.example.de");
        const { id } = await makeKey(mine.owner, mine.organizationId, "read");

        for (const role of ["member", "viewer"]) {
            // eslint-disable-next-line no-await-in-loop -- two roles, one after another
            const person = await signIn(`it-api-${role}@example.com`, `Api ${role}`);

            // eslint-disable-next-line no-await-in-loop -- two roles, one after another
            await addMember(mine.organizationId, person, role);

            // eslint-disable-next-line no-await-in-loop -- two roles, one after another
            expect((await rpc(person, "api_keys:create", { days: 0, name: "x", scope: "read" }, mine.organizationId)).code, role).toBe("FORBIDDEN");
            // eslint-disable-next-line no-await-in-loop -- two roles, one after another
            expect((await rpc(person, "api_keys:list", {}, mine.organizationId)).code, role).toBe("FORBIDDEN");
            // eslint-disable-next-line no-await-in-loop -- two roles, one after another
            expect((await rpc(person, "api_keys:revoke", { id }, mine.organizationId)).code, role).toBe("FORBIDDEN");
        }
    }, 120_000);

    it("limits a key to 120 requests a minute and answers the rest 429 in the API's shape", async () => {
        const mine = await seed("it-api-g@example.com", "Api Sieben", "apisieben.example.de");
        const { key } = await makeKey(mine.owner, mine.organizationId, "read");
        let answered = 0;
        let limited: Response | undefined;

        // The counter's window is a fixed minute, so a burst that crosses a minute boundary starts again: go on until one is refused (two windows' worth at most).
        while (limited === undefined && answered < 250) {
            // eslint-disable-next-line no-await-in-loop -- counted one after another
            const response = await call("/api/v1/sites", key);

            if (response.status === 429) {
                limited = response;
            } else {
                expect(response.status).toBe(200);
                answered += 1;
            }
        }

        expect(limited, "no 429 after 250 requests").toBeDefined();
        expect(answered).toBeLessThanOrEqual(240);
        expect(limited?.headers.get("retry-after")).toBe("60");
        expect(await errorOf(limited as Response)).toMatchObject({ code: "rate_limited" });
    }, 120_000);

    it("serves the OpenAPI document without a key, and answers any other path under /api/v1 as JSON", async () => {
        const document = await call("/api/v1/openapi.json", undefined);
        const body = (await document.json()) as { openapi: string; paths: Record<string, unknown> };

        expect(document.status).toBe(200);
        expect(body.openapi).toMatch(/^3\./);
        expect(Object.keys(body.paths).sort()).toStrictEqual(["/api/v1/runs/{id}", "/api/v1/runs/{id}/findings", "/api/v1/sites", "/api/v1/sites/{id}/runs"]);

        const missing = await call("/api/v1/nothing", undefined);

        expect(missing.status).toBe(404);
        expect(await errorOf(missing)).toMatchObject({ code: "not_found" });
    }, 60_000);
});
