import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BASE, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

/*
 * The agent pages and the discovery documents (plan 039) on the dev worker: every address they give answers, the page's tool table is the
 * tool list a real token gets from `/mcp`, and the server card names the resource the protected-resource document names. Runs unless
 * MCP_ENABLED=0 is in `.dev.vars`.
 */

const up = await serverUp();
const enabled = !/^MCP_ENABLED="?0"?$/m.test((() => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})());

/** An address a document gives, on this worker: the card links its page on SITE_URL, so only the path and query count, never the host. */
const onWorker = (address: string): URL => {
    const parsed = new URL(address, BASE);

    return new URL(`${parsed.pathname}${parsed.search}`, BASE);
};

const get = async (path: string): Promise<{ body: string; response: Response }> => {
    const response = await fetch(onWorker(path), { redirect: "manual" });

    return { body: await response.text(), response };
};

const urlsOf = (document: string): string[] => [...document.matchAll(/https?:\/\/[^\s"'<>)]+|\]\((\/[^)]*)\)/gu)].map((match) => match[1] ?? match[0]);

/** Registers the tests of the flag's state on this stack only: the other state's would always skip, and the e2e run counts a skip as a failure. */
const describeWhen = (state: boolean, name: string, tests: () => void): void => {
    if (enabled === state) {
        describe.skipIf(!up)(name, tests);
    }
};

describeWhen(true, "the agent pages (real dev worker)", () => {
    it("answers 200 for each page, each Markdown twin, llms.txt and the discovery documents", async () => {
        for (const path of ["/ki-agenten", "/en/agents", "/ki-agenten/api", "/en/agents/api", "/ki-agenten.md", "/en/agents.md", "/llms.txt", "/mcp/server-card", "/.well-known/api-catalog", "/api/v1/openapi.json"]) {
            expect((await get(path)).response.status, path).toBe(200);
        }
    });

    it("answers every address llms.txt, the server card and the API catalog give with 200, the MCP endpoint with 401", async () => {
        const llms = (await get("/llms.txt")).body;
        const card = (await get("/mcp/server-card")).body;
        const catalog = (await get("/.well-known/api-catalog")).body;

        expect(() => JSON.parse(card)).not.toThrow();
        expect(() => JSON.parse(catalog)).not.toThrow();

        // The catalog's `anchor` names the API itself, the context of its links; it is no page to fetch.
        const targets = (JSON.parse(catalog) as { linkset: Array<Record<string, unknown>> }).linkset.flatMap(({ anchor: _anchor, ...links }) => urlsOf(JSON.stringify(links)));

        for (const url of new Set([...urlsOf(llms), ...urlsOf(JSON.stringify(JSON.parse(card.replace(/"\$schema":"[^"]*",?/u, "")))), ...targets])) {
            const path = new URL(url, BASE).pathname;

            expect((await get(url)).response.status, url).toBe(path === "/mcp" ? 401 : 200);
        }
    });

    it("has the server card name the resource the protected-resource document names, and the catalog the OpenAPI file", async () => {
        const resource = JSON.parse((await get("/.well-known/oauth-protected-resource/mcp")).body) as { resource: string };
        const card = JSON.parse((await get("/mcp/server-card")).body) as { remotes: Array<{ url: string }> };
        const catalog = JSON.parse((await get("/.well-known/api-catalog")).body) as { linkset: Array<{ "service-desc": Array<{ href: string }> }> };
        const authorisation = JSON.parse((await get("/.well-known/oauth-authorization-server/api/auth")).body) as { registration_endpoint?: string };

        expect(card.remotes[0]?.url).toBe(resource.resource);
        expect(catalog.linkset[0]?.["service-desc"][0]?.href).toBe(`${BASE}/api/v1/openapi.json`);
        expect(authorisation.registration_endpoint).toBeTruthy();
    });

    it("answers a HEAD on the API catalog with the Link header of RFC 9727", async () => {
        const response = await fetch(new URL("/.well-known/api-catalog", BASE), { method: "HEAD" });

        expect(response.status).toBe(200);
        expect(response.headers.get("link")).toBe('</.well-known/api-catalog>; rel="api-catalog"');
    });

    it("lists on the page the tools a personal token gets from /mcp", async () => {
        const owner = await signIn("it-agent-pages@example.com", "Agent Pages");
        const organizationId = await createOrganization(owner, "Agent Pages");
        const created = await rpc<{ key: string }>(owner, "tokens:create", { days: 30, name: "pages", write: true }, organizationId);

        expect(created.ok, created.message).toBe(true);

        const answer = await fetch(`${BASE}/mcp`, {
            body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list", params: {} }),
            headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "x-api-key": created.value?.key ?? "" },
            method: "POST",
        });
        const served = ((await answer.json()) as { result: { tools: Array<{ name: string }> } }).result.tools.map((entry) => entry.name);
        const page = (await get("/en/agents.md")).body;
        const listed = [...page.matchAll(/^\| `(?<name>[a-z_]+)` \|/gmu)].map((match) => match.groups?.["name"] ?? "");

        expect(answer.status).toBe(200);
        expect(listed).toStrictEqual(served);

        await clearOrganizations(owner);
    });
});

describeWhen(false, "the agent pages with the flag off (real dev worker)", () => {
    it("answers 404 for the four pages, the twins, llms.txt's agent section, the card and the catalog, and leaves the OpenAPI file public", async () => {
        for (const path of ["/ki-agenten", "/en/agents", "/ki-agenten/api", "/en/agents/api", "/ki-agenten.md", "/en/agents.md", "/mcp/server-card", "/.well-known/api-catalog"]) {
            expect((await get(path)).response.status, path).toBe(404);
        }

        expect((await get("/llms.txt")).body).not.toMatch(/ki-agenten|agents|server-card/iu);
        expect((await get("/api/v1/openapi.json")).response.status).toBe(200);
    });
});
