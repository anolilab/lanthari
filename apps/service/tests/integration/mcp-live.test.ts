import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { devVar } from "../../scripts/dev-vars";
import type { Session } from "./harness";
import { addMember, BASE, clearOrganizations, createOrganization, endRefreshReplay, makePlatformAdmin, registerMcpClient, removeMember, rpc, serverUp, signIn } from "./harness";

/*
 * The MCP server end to end (plan 012, steps 9 and 11) on the dev worker: the tools a token sees, the work order, a status
 * set by an agent, and the boundaries: another organisation, a token anywhere but /mcp, a role that may not write.
 */

const up = await serverUp();
const enabled = !/^MCP_ENABLED="?0"?$/m.test((() => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})());
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");
const REDIRECT = "http://127.0.0.1:33418/callback";

type Credential = { bearer: string } | { key: string };

interface RpcAnswer {
    error?: { code: number; message: string };
    result?: { content?: { text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown>; tools?: { name: string }[] };
}

const mcp = async (credential: Credential, method: string, params: Record<string, unknown> = {}): Promise<{ body: RpcAnswer; status: number }> => {
    const response = await fetch(`${BASE}/mcp`, {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
        headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...("key" in credential ? { "x-api-key": credential.key } : { authorization: `Bearer ${credential.bearer}` }) },
        method: "POST",
    });

    return { body: (await response.json().catch(() => ({}))) as RpcAnswer, status: response.status };
};

const tool = async (credential: Credential, name: string, args: Record<string, unknown> = {}) => (await mcp(credential, "tools/call", { arguments: args, name })).body.result;

const token = async (owner: Session, organizationId: string, write: boolean): Promise<string> => {
    const created = await rpc<{ key: string }>(owner, "tokens:create", { days: 30, name: write ? "write" : "read", write }, organizationId);

    expect(created.ok, created.message).toBe(true);

    return created.value?.key ?? "";
};

/** An organisation with one checked site, from the recorded report. */
const seeded = async (owner: Session, name: string): Promise<{ organizationId: string; siteId: string }> => {
    const organizationId = await createOrganization(owner, name);
    const result = await rpc(owner, "dev:seedDemo", { sites: [{ address: "mcp-demo.de", name: "MCP Demo", reports: [recorded.replaceAll("anolilab.com", "mcp-demo.de")], verified: true }] }, organizationId);

    expect(result.ok, result.message).toBe(true);

    const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);

    return { organizationId, siteId: list.value?.sites[0]?.site._id ?? "" };
};

interface Grant {
    access: string;
    clientId: string;
    refresh: string;
}

/** An OAuth grant for `session`'s organisation, through the same steps as the browser pages; a new client unless `clientId` is given. */
const grant = async (session: Session, organizationId: string, scope = "lanthari:read lanthari:write", clientId?: string): Promise<Grant> => {
    const auth = async (path: string, body?: unknown) => {
        const response = await fetch(`${BASE}/api/auth${path}`, {
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE },
            method: body === undefined ? "GET" : "POST",
        });

        return (await response.json()) as Record<string, unknown>;
    };
    // As an MCP client registers: without the person's session.
    const client = clientId === undefined ? (await registerMcpClient(REDIRECT)).body : { client_id: clientId };
    const verifier = randomBytes(32).toString("base64url");
    const start = await auth(
        `/oauth2/authorize?${new URLSearchParams({
            client_id: String(client["client_id"]),
            code_challenge: createHash("sha256").update(verifier).digest("base64url"),
            code_challenge_method: "S256",
            redirect_uri: REDIRECT,
            resource: `${BASE}/mcp`,
            response_type: "code",
            scope,
            state: "t",
        }).toString()}`,
    );
    const signed = new URL(String(start["url"]), BASE).search.slice(1);

    await auth("/organization/set-active", { oauth_query: signed, organizationId });

    const next = await auth("/oauth2/continue", { oauth_query: signed, postLogin: true });
    const consent = await auth("/oauth2/consent", { accept: true, oauth_query: new URL(String(next["url"]), BASE).search.slice(1) });
    const code = new URL(String(consent["url"])).searchParams.get("code") ?? "";
    const exchanged = await fetch(`${BASE}/api/auth/oauth2/token`, {
        body: new URLSearchParams({ client_id: String(client["client_id"]), code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: REDIRECT, resource: `${BASE}/mcp` }),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        method: "POST",
    });

    const tokens = (await exchanged.json()) as { access_token?: string; refresh_token?: string };

    return { access: String(tokens.access_token), clientId: String(client["client_id"]), refresh: String(tokens.refresh_token ?? "") };
};

const accessToken = async (session: Session, organizationId: string): Promise<string> => (await grant(session, organizationId)).access;

const refresh = async (clientId: string, token: string): Promise<number> =>
    (
        await fetch(`${BASE}/api/auth/oauth2/token`, {
            body: new URLSearchParams({ client_id: clientId, grant_type: "refresh_token", refresh_token: token, resource: `${BASE}/mcp` }),
            headers: { "content-type": "application/x-www-form-urlencoded" },
            method: "POST",
        })
    ).status;

describe.skipIf(!up || !enabled)("the MCP server (real dev worker)", () => {
    it("signs an assistant in as the directories ask: a refresh token that rotates, invalid_grant for a dead one, iss on every answer, and every tool with that token", async () => {
        const owner = await signIn("it-mcp-proof@example.com", "MCP Proof");
        const { organizationId, siteId } = await seeded(owner, "MCP Nachweis");
        const exchange = async (body: Record<string, string>) => {
            const response = await fetch(`${BASE}/api/auth/oauth2/token`, { body: new URLSearchParams(body), headers: { "content-type": "application/x-www-form-urlencoded" }, method: "POST" });

            return { body: (await response.json()) as Record<string, unknown>, status: response.status };
        };
        const metadata = (await (await fetch(`${BASE}/.well-known/oauth-authorization-server/api/auth`)).json()) as Record<string, unknown>;

        expect(metadata).toMatchObject({ authorization_response_iss_parameter_supported: true, code_challenge_methods_supported: ["S256"] });
        expect(metadata["token_endpoint_auth_methods_supported"]).toContain("none");

        const first = await grant(owner, organizationId, "offline_access lanthari:read lanthari:write");
        const renew = async (token: string) => exchange({ client_id: first.clientId, grant_type: "refresh_token", refresh_token: token, resource: `${BASE}/mcp` });
        const second = await renew(first.refresh);
        const rotated = String(second.body["refresh_token"] ?? "");

        expect(second.status).toBe(200);
        expect(rotated).not.toBe("");
        expect(rotated).not.toBe(first.refresh);

        // A repeat within half a minute gets the first answer again, not a new token: a client that lost the answer is not signed out.
        expect((await renew(first.refresh)).body["refresh_token"]).toBe(rotated);

        const third = await renew(rotated);
        const bearer = String(third.body["access_token"] ?? "");

        expect(third.status).toBe(200);
        expect(await renew("no-such-token")).toMatchObject({ body: { error: "invalid_grant" }, status: 400 });

        // Every tool once, with the token of the refreshed sign-in.
        const plan = await tool({ bearer }, "get_fix_plan", { siteId });
        const finding = ((plan?.structuredContent?.["findings"] ?? []) as { anchor: string; requiresHumanReview: boolean }[]).find((entry) => !entry.requiresHumanReview)?.anchor ?? "";
        const sites = await tool({ bearer }, "list_sites", {});
        const runId = (sites?.structuredContent?.["sites"] as { id: string; lastRun?: { runId: string } }[] | undefined)?.find((site) => site.id === siteId)?.lastRun?.runId ?? "";
        const who = await tool({ bearer }, "whoami", {});

        expect(who?.structuredContent).toEqual({ organization: "MCP Nachweis", role: "owner", scopes: expect.arrayContaining(["lanthari:read", "lanthari:write"]) });
        expect(JSON.stringify(who)).not.toContain(owner.userId);

        for (const [name, args] of [
            ["get_finding", { anchor: finding, siteId }],
            ["get_check", { runId }],
            ["set_finding_status", { anchor: finding, siteId, status: "fixed" }],
            ["start_check", { siteId }],
        ] as const) {
            // eslint-disable-next-line no-await-in-loop -- in order: the check starts last
            const answer = await tool({ bearer }, name, args);

            expect(answer?.isError, `${name}: ${answer?.content?.[0]?.text ?? ""}`).toBeFalsy();
        }

        expect(plan?.isError).toBeFalsy();
        expect(sites?.isError).toBeFalsy();

        // After that a used token is dead, and showing it ends the whole chain: the newest one is dead too.
        endRefreshReplay(first.clientId);
        expect(await renew(first.refresh)).toMatchObject({ body: { error: "invalid_grant" }, status: 400 });
        expect(await renew(String(third.body["refresh_token"]))).toMatchObject({ body: { error: "invalid_grant" }, status: 400 });

        // An error answer of the authorisation names the issuer too (RFC 9207), equal to the metadata's.
        const refused = await fetch(
            `${BASE}/api/auth/oauth2/authorize?${new URLSearchParams({ client_id: first.clientId, code_challenge: "x".repeat(43), code_challenge_method: "S256", redirect_uri: REDIRECT, resource: `${BASE}/mcp`, response_type: "code", scope: "lanthari:everything", state: "t" }).toString()}`,
            { headers: { cookie: owner.cookie }, redirect: "manual" },
        );
        const location = refused.headers.get("location") ?? String(((await refused.json()) as { url?: string }).url);
        const answer = new URL(location, BASE).searchParams;

        expect(location.startsWith(REDIRECT)).toBe(true);
        expect(answer.get("error")).toBe("invalid_scope");
        expect(answer.get("iss")).toBe(metadata["issuer"]);

        await clearOrganizations(owner);
    }, 60_000);

    it("shows seven tools with write access and five without, and answers 401 without a credential", async () => {
        const owner = await signIn("it-mcp-tools@example.com", "MCP Tools");
        const { organizationId } = await seeded(owner, "MCP Werkzeuge");
        const names = async (key: string) => ((await mcp({ key }, "tools/list")).body.result?.tools ?? []).map((entry) => entry.name).sort();

        expect(await names(await token(owner, organizationId, true))).toEqual(["get_check", "get_finding", "get_fix_plan", "list_sites", "set_finding_status", "start_check", "whoami"]);
        expect(await names(await token(owner, organizationId, false))).toEqual(["get_check", "get_finding", "get_fix_plan", "list_sites", "whoami"]);
        expect((await mcp({ key: "not-a-token" }, "tools/list")).status).toBe(401);

        await clearOrganizations(owner);
    });

    it("gives an agent the work order; it may mark a fix, a person ignores, and legal findings stay with people", async () => {
        const owner = await signIn("it-mcp-plan@example.com", "MCP Plan");
        const { organizationId, siteId } = await seeded(owner, "MCP Plan Agentur");
        const key = await token(owner, organizationId, true);
        const plan = await tool({ key }, "get_fix_plan", { siteId });
        const findings = (plan?.structuredContent?.["findings"] ?? []) as { anchor: string; change?: string; requiresHumanReview: boolean; status: string; verify?: string }[];

        expect(plan?.isError).toBeFalsy();
        expect(findings.length).toBeGreaterThan(0);
        expect(findings.every((finding) => finding.anchor !== "" && finding.status === "open" && typeof finding.change === "string" && typeof finding.verify === "string")).toBe(true);

        const plain = findings.find((finding) => !finding.requiresHumanReview)?.anchor ?? "";
        const legal = findings.find((finding) => finding.requiresHumanReview)?.anchor ?? "";

        expect(plain).not.toBe("");
        expect(legal).not.toBe("");

        // A fix the agent made, recorded as an MCP write.
        expect((await tool({ key }, "set_finding_status", { anchor: plain, note: "agent", siteId, status: "fixed" }))?.isError).toBeFalsy();

        const feed = await rpc<{ activity: { action: string; meta?: { via?: string } }[] }>(owner, "saas:overview", {}, organizationId);

        expect(feed.value?.activity.find((entry) => entry.action === "finding.fixed")?.meta?.via).toBe("mcp");

        // Silencing a finding and deciding a legal one are refused to the agent, even if it calls the function directly.
        const ignored = await tool({ key }, "set_finding_status", { anchor: plain, siteId, status: "ignored" });

        expect(ignored?.isError).toBe(true);
        expect(ignored?.content?.[0]?.text).toContain("FORBIDDEN");
        expect((await tool({ key }, "set_finding_status", { anchor: legal, siteId, status: "fixed" }))?.content?.[0]?.text).toContain("legal review");

        // The person ignores it in the app; it then leaves the work order.
        expect(await rpc(owner, "findings:setStatus", { anchor: legal, siteId, status: "ignored" }, organizationId)).toMatchObject({ ok: true });

        const again = (await tool({ key }, "get_fix_plan", { siteId }))?.structuredContent?.["findings"] as { anchor: string }[];

        expect(again.some((finding) => finding.anchor === legal)).toBe(false);

        await clearOrganizations(owner);
    });

    it("narrows a token to its consent, and a revoked grant's refresh token stays dead when the client is approved again", async () => {
        const owner = await signIn("it-mcp-refresh@example.com", "MCP Refresh");
        const { organizationId } = await seeded(owner, "MCP Refresh Agentur");
        const first = await grant(owner, organizationId, "offline_access lanthari:read lanthari:write");
        const names = async (bearer: string) => ((await mcp({ bearer }, "tools/list")).body.result?.tools ?? []).map((entry) => entry.name);
        const session = { "content-type": "application/json", cookie: owner.cookie, origin: BASE };
        const consents = async () => (await (await fetch(`${BASE}/api/auth/oauth2/get-consents`, { headers: { cookie: owner.cookie } })).json()) as { clientId: string; id: string }[];

        expect(first.refresh).not.toBe("");
        expect(await names(first.access)).toContain("set_finding_status");

        // The person narrows the consent to reading: a token issued under the wider one loses write at once.
        const mine = (await consents()).find((consent) => consent.clientId === first.clientId);

        expect((await fetch(`${BASE}/api/auth/oauth2/update-consent`, { body: JSON.stringify({ id: mine?.id, update: { scopes: ["offline_access", "lanthari:read"] } }), headers: session, method: "POST" })).status).toBe(200);
        expect(await names(first.access)).not.toContain("set_finding_status");

        // Revoking deletes the refresh tokens; approving the same client again does not bring them back.
        await fetch(`${BASE}/api/auth/oauth2/delete-consent`, { body: JSON.stringify({ id: mine?.id }), headers: session, method: "POST" });

        expect(await refresh(first.clientId, first.refresh)).not.toBe(200);

        const second = await grant(owner, organizationId, "offline_access lanthari:read", first.clientId);

        expect(await names(second.access)).not.toContain("set_finding_status");
        expect(await refresh(first.clientId, first.refresh)).not.toBe(200);
        expect(await refresh(first.clientId, second.refresh)).toBe(200);

        await clearOrganizations(owner);
    });

    it("ends an OAuth grant when the person revokes it, and a token when its person is suspended", async () => {
        const owner = await signIn("it-mcp-revoke@example.com", "MCP Revoke");
        const { organizationId } = await seeded(owner, "MCP Widerruf");
        const bearer = await accessToken(owner, organizationId);

        expect((await mcp({ bearer }, "tools/list")).status).toBe(200);

        const consents = (await (await fetch(`${BASE}/api/auth/oauth2/get-consents`, { headers: { cookie: owner.cookie } })).json()) as { id: string }[];

        for (const consent of consents) {
            await fetch(`${BASE}/api/auth/oauth2/delete-consent`, { body: JSON.stringify({ id: consent.id }), headers: { "content-type": "application/json", cookie: owner.cookie, origin: BASE }, method: "POST" });
        }

        expect((await mcp({ bearer }, "tools/list")).status).toBe(401);

        // A platform admin suspends a person: their personal token stops at once.
        const member = await signIn(`it-mcp-suspend-${Date.now().toString(36)}@example.com`, "MCP Suspend");

        await addMember(organizationId, member, "admin");

        const key = await token(member, organizationId, false);
        const platform = await signIn("it-mcp-platform@example.com", "MCP Platform");

        makePlatformAdmin(platform);
        expect((await mcp({ key }, "tools/list")).status).toBe(200);
        await fetch(`${BASE}/api/auth/admin/ban-user`, { body: JSON.stringify({ userId: member.userId }), headers: { "content-type": "application/json", cookie: platform.cookie, origin: BASE }, method: "POST" });
        expect((await mcp({ key }, "tools/list")).status).toBe(401);

        // Creating a client by hand is for platform admins only.
        const made = await fetch(`${BASE}/api/auth/oauth2/create-client`, {
            body: JSON.stringify({ client_name: "Fake", redirect_uris: ["https://example.com/cb"] }),
            headers: { "content-type": "application/json", cookie: owner.cookie, origin: BASE },
            method: "POST",
        });

        expect(made.status).toBeGreaterThanOrEqual(400);

        await clearOrganizations(owner);
    });

    it("keeps a token to its organisation, and to /mcp", async () => {
        const owner = await signIn("it-mcp-bound@example.com", "MCP Bound");
        const { organizationId } = await seeded(owner, "MCP Eigene");
        const key = await token(owner, organizationId, true);
        const other = await signIn(`it-mcp-other-${Date.now().toString(36)}@example.com`, "MCP Other");
        const foreign = await seeded(other, "MCP Fremde");

        // Another organisation's site: refused, never shown.
        const plan = await tool({ key }, "get_fix_plan", { siteId: foreign.siteId });

        expect(plan?.isError).toBe(true);

        // The same token on the functions endpoint is no identity at all: every call is refused, billing included.
        for (const functionPath of ["sites:list", "payment:checkout", "payment:portal", "tokens:create"]) {
            const response = await fetch(`${BASE}/_lunora/rpc`, {
                body: JSON.stringify({ args: functionPath === "payment:checkout" ? { priceId: "prod_pro" } : {}, functionPath, shardKey: organizationId }),
                headers: { "content-type": "application/json", origin: BASE, "x-api-key": key },
                method: "POST",
            });
            const body = (await response.json()) as { error?: { code: string } };

            expect(body.error?.code, functionPath).toMatch(/FORBIDDEN|UNAUTHORIZED/);
        }

        await clearOrganizations(other);
        await clearOrganizations(owner);
    });

    it("lets a viewer's OAuth token read, but not write, whatever scope it was granted", async () => {
        const owner = await signIn("it-mcp-roles@example.com", "MCP Roles");
        const { organizationId, siteId } = await seeded(owner, "MCP Rollen");
        const viewer = await signIn(`it-mcp-viewer-${Date.now().toString(36)}@example.com`, "MCP Viewer");

        await addMember(organizationId, viewer, "viewer");

        const bearer = await accessToken(viewer, organizationId);
        const plan = await tool({ bearer }, "get_fix_plan", { siteId });
        const anchor = ((plan?.structuredContent?.["findings"] ?? []) as { anchor: string }[])[0]?.anchor ?? "";

        expect(plan?.isError).toBeFalsy();
        expect(anchor).not.toBe("");

        const write = await tool({ bearer }, "set_finding_status", { anchor, siteId, status: "fixed" });

        expect(write?.isError).toBe(true);
        expect(write?.content?.[0]?.text).toContain("FORBIDDEN");

        await clearOrganizations(owner);
    });

    it("refuses a long note, an unknown anchor and an oversized request, and a member who left on the next call", async () => {
        const owner = await signIn("it-mcp-edges@example.com", "MCP Edges");
        const { organizationId, siteId } = await seeded(owner, "MCP Grenzen");
        const admin = await signIn(`it-mcp-admin-${Date.now().toString(36)}@example.com`, "MCP Admin");

        await addMember(organizationId, admin, "admin");

        const key = await token(admin, organizationId, true);
        const anchor = (((await tool({ key }, "get_fix_plan", { siteId }))?.structuredContent?.["findings"] ?? []) as { anchor: string; requiresHumanReview: boolean }[]).find((finding) => !finding.requiresHumanReview)?.anchor ?? "";

        expect((await tool({ key }, "set_finding_status", { anchor: "nobody|nothing", siteId, status: "fixed" }))?.isError).toBe(true);

        // The tool cuts a note to 500 characters; the function refuses anything longer.
        expect((await tool({ key }, "set_finding_status", { anchor, note: "x".repeat(600), siteId, status: "fixed" }))?.isError).toBeFalsy();
        expect((await rpc<{ note?: string }[]>(owner, "findings:list", { siteId }, organizationId)).value?.[0]?.note?.length).toBe(500);
        expect(await rpc(owner, "findings:setStatus", { anchor, note: "x".repeat(501), siteId, status: "ignored" }, organizationId)).toMatchObject({ ok: false });

        const big = await fetch(`${BASE}/mcp`, {
            body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list", params: { padding: "x".repeat(140 * 1024) } }),
            headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "x-api-key": key },
            method: "POST",
        });

        expect(big.status).toBeGreaterThanOrEqual(400);

        // Removed from the organisation: the token stops working at once.
        removeMember(organizationId, admin);

        expect((await mcp({ key }, "tools/list")).status).toBe(401);

        await clearOrganizations(owner);
    });

    it("counts each tool call for the platform admin, and keeps its time and outcome for Studio", async () => {
        const platform = await signIn("it-mcp-platform@example.com", "MCP Platform");

        makePlatformAdmin(platform);

        const owner = await signIn("it-mcp-count@example.com", "MCP Count");
        const { organizationId } = await seeded(owner, "MCP Count");
        const key = await token(owner, organizationId, false);
        const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
        const counters = async (): Promise<Record<string, number>> => {
            const read = await rpc<{ count: number; metric: string }[]>(platform, "metrics:daily", { from: day(-1), to: day(1) });

            expect(read.ok, read.message).toBe(true);

            const sums: Record<string, number> = {};

            for (const { count, metric } of read.value ?? []) {
                sums[metric] = (sums[metric] ?? 0) + count;
            }

            return sums;
        };
        /** The calls in the metric history of the root shard, by tool and outcome, read as Studio reads them. */
        const history = async (): Promise<Record<string, number>> => {
            const response = await fetch(`${BASE}/_lunora/rpc`, {
                body: JSON.stringify({ args: { name: "mcp.server.operation.duration" }, functionPath: "__lunora_admin__:getMetricHistory" }),
                headers: { authorization: `Bearer ${devVar("LUNORA_ADMIN_TOKEN") ?? ""}`, "content-type": "application/json" },
                method: "POST",
            });
            const { result } = (await response.json()) as { result?: { series: { attributes: Record<string, string>; points: { count: number }[] }[] } };

            expect(response.status).toBe(200);

            return Object.fromEntries(
                (result?.series ?? []).map(({ attributes, points }) => [
                    `${attributes["gen_ai.tool.name"] ?? ""} ${attributes["error.type"] === undefined ? "ok" : "failed"}`,
                    points.reduce((sum, { count }) => sum + count, 0),
                ]),
            );
        };
        const [countersBefore, historyBefore] = [await counters(), await history()];

        expect((await tool({ key }, "list_sites"))?.isError).toBeUndefined();
        expect((await tool({ key }, "list_sites"))?.isError).toBeUndefined();
        // A tool this read-only token does not have: the name the caller sent is not stored.
        expect((await tool({ key }, "start_check", { siteId: "x" }))?.isError).toBe(true);

        const added = (before: Record<string, number>, after: Record<string, number>, name: string): number => (after[name] ?? 0) - (before[name] ?? 0);

        // The count is made after the answer.
        await expect
            .poll(async () => {
                const after = await counters();

                return ["assistant_call_list_sites", "assistant_call_failed", "assistant_call_start_check"].map((name) => added(countersBefore, after, name));
            })
            .toEqual([2, 1, 0]);

        const after = await history();

        expect(["list_sites ok", "unknown failed", "start_check failed"].map((name) => added(historyBefore, after, name))).toEqual([2, 1, 0]);
    });

    it("starts a check and follows it, and reads one finding by its anchor", async () => {
        const owner = await signIn("it-mcp-check@example.com", "MCP Check");
        const { organizationId, siteId } = await seeded(owner, "MCP Prüfung");
        const key = await token(owner, organizationId, true);
        const anchor = (((await tool({ key }, "get_fix_plan", { siteId }))?.structuredContent?.["findings"] ?? []) as { anchor: string }[])[0]?.anchor ?? "";
        const one = await tool({ key }, "get_finding", { anchor, siteId });

        expect(one?.isError).toBeFalsy();
        expect((one?.structuredContent?.["finding"] as { anchor?: string } | undefined)?.anchor).toBe(anchor);

        // A site whose address belongs to no one: the check runs and fails as unreachable, contacting no site.
        const host = `lanthari-e2e-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.de`;
        const added = await rpc(owner, "dev:seedDemo", { sites: [{ address: host, name: "Leer", reports: [], verified: true }] }, organizationId);

        expect(added.ok, added.message).toBe(true);

        const empty = (await rpc<{ sites: { site: { _id: string; name: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites.find((entry) => entry.site.name === "Leer")?.site._id ?? "";
        const started = await tool({ key }, "start_check", { siteId: empty });
        const runId = String(started?.structuredContent?.["runId"] ?? "");

        expect(started?.isError).toBeFalsy();
        expect(runId).not.toBe("");

        let state = "running";

        for (let attempt = 0; attempt < 60 && state === "running"; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            state = String((await tool({ key }, "get_check", { runId }))?.structuredContent?.["state"] ?? "running");
        }

        expect(state).toBe("failed");

        await clearOrganizations(owner);
    }, 180_000);
});
