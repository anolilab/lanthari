import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { addMember, backdateClient, BASE, clearOrganizations, clientExists, createOrganization, makePlatformAdmin, registerMcpClient, rpc, serverUp, signIn } from "./harness";

/*
 * The MCP server's OAuth side (plan 012, step 8) on the dev worker: discovery, client registration, the authorization with
 * the organisation step and consent, the token's organisation claim, and personal tokens. Driven over HTTP the way the
 * browser pages call the provider, so it needs no browser. Runs unless MCP_ENABLED=0 is in `.dev.vars`.
 */

const up = await serverUp();
const enabled = !/^MCP_ENABLED="?0"?$/m.test((() => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})());
const REDIRECT = "http://127.0.0.1:33418/callback";
/** The window of the `/mcp` limiter, and how long the loop of 305 requests may take within it (it takes a few seconds). */
const WINDOW_MS = 60_000;
const LOOP_BUDGET_MS = 30_000;

const json = async (path: string, init: { body?: unknown; cookie?: string; method?: string } = {}): Promise<{ data: Record<string, unknown>; status: number }> => {
    const response = await fetch(`${BASE}/api/auth${path}`, {
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        headers: { "content-type": "application/json", origin: BASE, ...(init.cookie ? { cookie: init.cookie } : {}) },
        method: init.method ?? (init.body === undefined ? "GET" : "POST"),
        redirect: "manual",
    });

    return { data: (await response.json().catch(() => ({}))) as Record<string, unknown>, status: response.status };
};

const register = async (): Promise<string> => {
    const { body, status } = await registerMcpClient(REDIRECT);

    expect(status, JSON.stringify(body)).toBe(201);

    return String(body["client_id"]);
};

/** The signed authorize query a provider page carries in its address. */
const queryOf = (url: unknown): string => new URL(String(url), BASE).search.slice(1);

/** The authorization as the pages run it: picker (set-active, continue), consent. Answers the client's code, or the failing step. */
const authorize = async (session: Session, clientId: string, organizationId: string): Promise<{ code?: string; step?: string; verifier: string }> => {
    const verifier = randomBytes(32).toString("base64url");
    const query = new URLSearchParams({
        client_id: clientId,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
        redirect_uri: REDIRECT,
        resource: `${BASE}/mcp`,
        response_type: "code",
        scope: "offline_access lanthari:read lanthari:write",
        state: "test",
    });
    const start = await json(`/oauth2/authorize?${query.toString()}`, { cookie: session.cookie });

    expect(String(start.data["url"])).toContain("/auth/mcp-organisation");

    const signed = queryOf(start.data["url"]);
    const picked = await json("/organization/set-active", { body: { oauth_query: signed, organizationId }, cookie: session.cookie });

    if (picked.status !== 200) {
        return { step: "set-active", verifier };
    }

    const next = await json("/oauth2/continue", { body: { oauth_query: signed, postLogin: true }, cookie: session.cookie });

    if (!String(next.data["url"] ?? "").includes("/auth/consent")) {
        return { step: `continue: ${JSON.stringify(next.data).slice(0, 120)}`, verifier };
    }

    const consent = await json("/oauth2/consent", { body: { accept: true, oauth_query: queryOf(next.data["url"]) }, cookie: session.cookie });
    const code = new URL(String(consent.data["url"] ?? "http://x/")).searchParams.get("code") ?? undefined;

    return code === undefined ? { step: `consent: ${JSON.stringify(consent.data).slice(0, 120)}`, verifier } : { code, verifier };
};

const exchange = async (clientId: string, code: string, verifier: string): Promise<Record<string, unknown>> => {
    const response = await fetch(`${BASE}/api/auth/oauth2/token`, {
        body: new URLSearchParams({ client_id: clientId, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: REDIRECT, resource: `${BASE}/mcp` }),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        method: "POST",
    });

    expect(response.status).toBe(200);

    return (await response.json()) as Record<string, unknown>;
};

const claimsOf = (token: unknown): Record<string, unknown> => JSON.parse(Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString()) as Record<string, unknown>;

describe.skipIf(!up || !enabled)("MCP sign-in and personal tokens (real dev worker)", () => {
    it("publishes the discovery documents for the /mcp resource", async () => {
        const resource = (await (await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`)).json()) as Record<string, unknown>;
        const server = (await (await fetch(`${BASE}/.well-known/oauth-authorization-server/api/auth`)).json()) as Record<string, unknown>;

        expect(resource).toMatchObject({ authorization_servers: [`${BASE}/api/auth`], resource: `${BASE}/mcp` });
        expect(server["scopes_supported"]).toEqual(expect.arrayContaining(["offline_access", "lanthari:read", "lanthari:write"]));
    });

    it("publishes the server card and the API catalog for the same resource the tokens are bound to", async () => {
        const resource = (await (await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`)).json()) as Record<string, unknown>;
        const cardResponse = await fetch(`${BASE}/mcp/server-card`, { headers: { accept: "application/mcp-server-card+json" } });
        const card = (await cardResponse.json()) as { remotes: Array<{ url: string }> };
        const catalog = await fetch(`${BASE}/.well-known/api-catalog`);

        expect(cardResponse.headers.get("content-type")).toBe("application/mcp-server-card+json");
        expect(card.remotes[0]?.url).toBe(resource["resource"]);
        expect(catalog.headers.get("content-type")).toContain("application/linkset+json");
        expect(catalog.headers.get("link")).toContain('rel="api-catalog"');
    });

    it("issues a token for the one organisation picked, and refuses an organisation the person does not belong to", async () => {
        const owner = await signIn("it-mcp-owner@example.com", "MCP Owner");
        const organizationId = await createOrganization(owner, "MCP Agentur");
        const stranger = await signIn(`it-mcp-stranger-${Date.now().toString(36)}@example.com`, "MCP Stranger");
        const strangerOrg = await createOrganization(stranger, "Fremde Agentur");
        const clientId = await register();

        const granted = await authorize(owner, clientId, organizationId);

        expect(granted.step).toBeUndefined();

        const tokens = await exchange(clientId, granted.code ?? "", granted.verifier);
        const claims = claimsOf(tokens["access_token"]);

        expect(claims).toMatchObject({ aud: `${BASE}/mcp`, org: organizationId, sub: owner.userId });
        expect(String(claims["scope"])).toContain("lanthari:write");
        expect(typeof tokens["refresh_token"]).toBe("string");

        // Support acting as the owner gets no code, even for a client the owner already approved (no consent asked again).
        const platform = await signIn("it-mcp-support@example.com", "MCP Support");

        makePlatformAdmin(platform);

        const started = await fetch(`${BASE}/api/auth/admin/impersonate-user`, { body: JSON.stringify({ userId: owner.userId }), headers: { "content-type": "application/json", cookie: platform.cookie, origin: BASE }, method: "POST" });
        const jar = new Map(platform.cookie.split("; ").map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));

        for (const line of started.headers.getSetCookie()) {
            const pair = line.split(";")[0] ?? "";

            jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
        }

        const support: Session = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), userId: owner.userId };
        const query = new URLSearchParams({ client_id: clientId, code_challenge: "x".repeat(43), code_challenge_method: "S256", redirect_uri: REDIRECT, resource: `${BASE}/mcp`, response_type: "code", scope: "lanthari:read", state: "s" });
        const asSupport = await json(`/oauth2/authorize?${query.toString()}`, { cookie: support.cookie });

        expect(asSupport.status).toBe(403);
        expect(String(asSupport.data["url"] ?? "")).not.toContain("code=");

        // Another organisation: the switch is refused, so there is no consent and no code.
        const refused = await authorize(owner, clientId, strangerOrg);

        expect(refused.code).toBeUndefined();

        await clearOrganizations(stranger);
        await clearOrganizations(owner);
    });

    it("limits /mcp per address before any sign-in, and another address is not affected", async () => {
        const probe = async (address: string) =>
            (await fetch(`${BASE}/mcp`, { body: "{}", headers: { "cf-connecting-ip": address, "content-type": "application/json" }, method: "POST" })).status;
        const address = `198.51.100.${String(Math.floor(Math.random() * 250))}`;
        const statuses: number[] = [];

        // The binding counts in fixed windows that start on the minute (`wrangler.jsonc`, period 60). A loop that crosses a
        // minute boundary starts a new count and never reaches 429, so it must start where it ends inside one window.
        const phase = Date.now() % WINDOW_MS;

        if (phase > WINDOW_MS - LOOP_BUDGET_MS) {
            await new Promise((resolve) => {
                setTimeout(resolve, WINDOW_MS - phase + 100);
            });
        }

        const windowEnd = Date.now() - (Date.now() % WINDOW_MS) + WINDOW_MS;

        for (let index = 0; index < 305; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- one after another, as a client retrying would
            statuses.push(await probe(address));
        }

        expect(Date.now(), "the 305 requests took longer than the budget and crossed into the next window").toBeLessThan(windowEnd);
        expect(statuses.slice(0, 300).every((status) => status === 401)).toBe(true);
        expect(statuses.at(-1)).toBe(429);
        expect(await probe(`203.0.113.${String(Math.floor(Math.random() * 250))}`)).toBe(401);
    }, 120_000);

    it("deletes a client that sat unused for 30 days on the next registration, and keeps a fresh one and one in use", async () => {
        const owner = await signIn("it-mcp-prune@example.com", "MCP Prune");
        const organizationId = await createOrganization(owner, "Prune Agentur");
        const unused = await register();
        const fresh = await register();
        const used = await register();
        const granted = await authorize(owner, used, organizationId);

        expect(granted.step).toBeUndefined();

        backdateClient(unused, 40);
        backdateClient(used, 40);
        await register();

        expect(clientExists(unused)).toBe(false);
        expect(clientExists(fresh)).toBe(true);
        expect(clientExists(used)).toBe(true);

        await clearOrganizations(owner);
        // Four registrations: the registration limit can make them wait.
    }, 240_000);

    it("shows an owner every member's token and lets them revoke it; a demoted admin's token is deleted, not dormant", async () => {
        const owner = await signIn("it-mcp-all-owner@example.com", "Alle Inhaberin");
        const organizationId = await createOrganization(owner, "Alle Agentur");
        const admin = await signIn(`it-mcp-all-admin-${Date.now().toString(36)}@example.com`, "Alle Admin");

        await addMember(organizationId, admin, "admin");

        const mine = await rpc<{ id: string }>(owner, "tokens:create", { days: 30, name: "Inhaberin", write: false }, organizationId);
        const theirs = await rpc<{ id: string; key: string }>(admin, "tokens:create", { days: 30, name: "Admin", write: false }, organizationId);
        const second = await rpc<{ id: string; key: string }>(admin, "tokens:create", { days: 30, name: "Admin 2", write: false }, organizationId);

        expect([mine.ok, theirs.ok, second.ok]).toEqual([true, true, true]);

        const seenByOwner = (await rpc<{ id: string; mine: boolean; ownerName: string }[]>(owner, "tokens:list", {}, organizationId)).value ?? [];
        const seenByAdmin = (await rpc<{ id: string }[]>(admin, "tokens:list", {}, organizationId)).value ?? [];

        expect(seenByOwner).toEqual(expect.arrayContaining([expect.objectContaining({ id: theirs.value?.id, mine: false, ownerName: "Alle Admin" }), expect.objectContaining({ id: mine.value?.id, mine: true })]));
        expect(seenByAdmin.map((row) => row.id).sort()).toEqual([theirs.value?.id, second.value?.id].sort());
        expect(await rpc(admin, "tokens:revoke", { id: mine.value?.id ?? "" }, organizationId)).toMatchObject({ code: "NOT_FOUND", ok: false });
        expect(await rpc(owner, "tokens:revoke", { id: theirs.value?.id ?? "" }, organizationId)).toMatchObject({ ok: true });

        // Demoted to member and promoted again: the token made as an admin does not come back.
        const members = (await json(`/organization/list-members?organizationId=${organizationId}`, { cookie: owner.cookie })).data as { members?: { id: string; userId: string }[] };
        const memberId = members.members?.find((member) => member.userId === admin.userId)?.id ?? "";
        const role = async (next: string) => (await json("/organization/update-member-role", { body: { memberId, organizationId, role: next }, cookie: owner.cookie })).status;
        const mcpStatus = async (key: string) =>
            (await fetch(`${BASE}/mcp`, { body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }), headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "x-api-key": key }, method: "POST" })).status;

        expect(await mcpStatus(second.value?.key ?? "")).toBe(200);
        expect(await role("member")).toBe(200);
        expect(await role("admin")).toBe(200);
        expect(await mcpStatus(second.value?.key ?? "")).toBe(401);

        // Leaving on one's own drops the tokens too: coming back as an admin does not revive them.
        const third = await rpc<{ key: string }>(admin, "tokens:create", { days: 30, name: "Admin 3", write: false }, organizationId);

        expect(await mcpStatus(third.value?.key ?? "")).toBe(200);
        expect((await json("/organization/leave", { body: { organizationId }, cookie: admin.cookie })).status).toBe(200);

        await addMember(organizationId, admin, "admin");
        expect(await mcpStatus(third.value?.key ?? "")).toBe(401);

        // Each drop left one feed entry (the demotion and the leaving), with the member and a count and no token. Coming back with no token adds none.
        const feed = (await rpc<{ entries: { action: string; meta: Record<string, unknown>; subjectId?: string }[] }>(owner, "activity:forOrganization", {}, organizationId)).value?.entries ?? [];
        const dropped = feed.filter((entry) => entry.action === "mcp.tokens_dropped");

        expect(dropped).toHaveLength(2);
        expect(dropped.every((entry) => entry.subjectId === admin.userId && JSON.stringify(entry.meta) === '{"count":1}')).toBe(true);

        await clearOrganizations(owner);
    });

    it("lets an owner make, list and revoke a personal token for the organisation; a viewer may not", async () => {
        const owner = await signIn("it-mcp-tokens@example.com", "MCP Tokens");
        const organizationId = await createOrganization(owner, "Token Agentur");
        const created = await rpc<{ id: string; key: string }>(owner, "tokens:create", { days: 30, name: "CI", write: false }, organizationId);

        expect(created.ok, created.message).toBe(true);
        expect(created.value?.key.length).toBeGreaterThan(20);

        const listed = await rpc<{ id: string; name: string; write: boolean }[]>(owner, "tokens:list", {}, organizationId);

        expect(listed.value).toEqual([expect.objectContaining({ id: created.value?.id, name: "CI", write: false })]);
        expect(await rpc(owner, "tokens:revoke", { id: created.value?.id ?? "" }, organizationId)).toMatchObject({ ok: true });
        expect((await rpc<unknown[]>(owner, "tokens:list", {}, organizationId)).value).toEqual([]);

        const viewer = await signIn(`it-mcp-viewer-${Date.now().toString(36)}@example.com`, "MCP Viewer");

        await addMember(organizationId, viewer, "viewer");
        expect(await rpc(viewer, "tokens:create", { days: 30, name: "x", write: true }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });

        // Support acting as the owner may look around, not hand out a token that outlives the visit.
        const platform = await signIn("it-mcp-support@example.com", "MCP Support");

        makePlatformAdmin(platform);

        const started = await fetch(`${BASE}/api/auth/admin/impersonate-user`, { body: JSON.stringify({ userId: owner.userId }), headers: { "content-type": "application/json", cookie: platform.cookie, origin: BASE }, method: "POST" });
        const jar = new Map(platform.cookie.split("; ").map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));

        for (const line of started.headers.getSetCookie()) {
            const pair = line.split(";")[0] ?? "";

            jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
        }

        const support: Session = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), userId: owner.userId };

        await json("/organization/set-active", { body: { organizationId }, cookie: support.cookie });
        expect(await rpc(support, "tokens:create", { days: 30, name: "support", write: false }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });

        // The api-key plugin's own routes are closed: nobody sets a token's organisation from the browser.
        const direct = await json("/api-key/create", { body: { metadata: { organizationId }, name: "sneaky" }, cookie: viewer.cookie });

        expect(direct.status).toBe(404);

        await clearOrganizations(owner);
    });
});
