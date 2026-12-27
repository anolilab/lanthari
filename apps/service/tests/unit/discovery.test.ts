import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { API_CATALOG_PROFILE, apiCatalog, apiCatalogResponse, API_DOC_PATHS, OPENAPI_PATH } from "../../lunora/api/catalog";
import { mcpResource, MCP_SERVER } from "../../lunora/mcp/catalog";
import { matchesTag, serverCard, serverCardResponse, SERVER_CARD_SCHEMA } from "../../lunora/mcp/server-card";
import { SITE_URL } from "../../src/brand";

/** The discovery documents of the agent pages: the server card and the API catalog, on and off. */

const ON = { BETTER_AUTH_URL: "https://app.example/ignored/path", MCP_ENABLED: "1" };
const OFF = { BETTER_AUTH_URL: "https://app.example", MCP_ENABLED: "0" };
const get = (path: string, init: RequestInit = {}): Request => new Request(`https://app.example${path}`, init);

describe("the MCP server card", () => {
    it("points at the resource the tokens are bound to, the one the protected-resource document names", () => {
        const card = serverCard(ON) as { remotes: Array<{ type: string; url: string }> };

        expect(card.remotes).toHaveLength(1);
        expect(card.remotes[0]).toMatchObject({ type: "streamable-http", url: mcpResource(ON) });
        expect(card.remotes[0]?.url).toBe("https://app.example/mcp");
    });

    it("has the fields of the draft's schema, within its limits, and no tools", () => {
        const card = serverCard(ON) as Record<string, string | undefined>;

        expect(card["$schema"]).toBe(SERVER_CARD_SCHEMA);
        expect(card["name"]).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/u);
        // What a client sees once connected (`serverInfo`) must not contradict the card.
        expect(card["name"]).toBe(MCP_SERVER.name);
        expect(card["version"]).toBe(MCP_SERVER.version);
        expect(card["description"]?.length).toBeGreaterThanOrEqual(1);
        expect(card["description"]?.length).toBeLessThanOrEqual(100);
        expect(card["title"]?.length).toBeLessThanOrEqual(100);
        expect(Object.keys(card)).not.toContain("tools");
        expect(JSON.stringify(card)).not.toMatch(/garantiert|guarantee/iu);
    });

    it("says in a namespaced meta key what its sources say of it, with the scopes and the authorisation metadata", () => {
        const meta = (serverCard(ON) as { _meta: Record<string, Record<string, unknown>> })._meta;
        const own = Object.values(meta)[0] ?? {};

        expect(Object.keys(meta)[0]).toMatch(/^[a-z0-9.-]+\/[a-z]+$/u);
        expect(String(own["status"])).toContain("SEP-2127");
        expect(String(own["status"])).toContain("Final");
        expect(String(own["status"])).toContain("experimental");
        expect(String(own["status"])).not.toMatch(/\bdraft\b/iu);
        expect(own["scopes"]).toStrictEqual(["lanthari:read", "lanthari:write"]);
        expect(own["protectedResourceMetadata"]).toBe("https://app.example/.well-known/oauth-protected-resource/mcp");
    });

    it("answers with the media type of the draft, open CORS and an ETag, and 304 for the same tag", async () => {
        const response = await serverCardResponse(ON, get("/mcp/server-card"));
        const etag = response.headers.get("etag") ?? "";

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("application/mcp-server-card+json");
        expect(response.headers.get("access-control-allow-origin")).toBe("*");
        expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
        expect(etag).not.toBe("");
        expect(await response.json()).toStrictEqual(serverCard(ON));
        expect((await serverCardResponse(ON, get("/mcp/server-card", { headers: { "if-none-match": etag } }))).status).toBe(304);
        expect((await serverCardResponse(ON, get("/mcp/server-card", { headers: { "if-none-match": `W/${etag}` } }))).status).toBe(304);
        expect((await serverCardResponse(ON, get("/mcp/server-card", { headers: { "if-none-match": `"other", ${etag}` } }))).status).toBe(304);
        expect((await serverCardResponse(ON, get("/mcp/server-card", { headers: { "if-none-match": '"other"' } }))).status).toBe(200);
    });

    it("compares an If-None-Match list the way RFC 9110 does", () => {
        expect(matchesTag(null, '"a"')).toBe(false);
        expect(matchesTag("*", '"a"')).toBe(true);
        expect(matchesTag('"b",  W/"a"', '"a"')).toBe(true);
        expect(matchesTag('"b"', '"a"')).toBe(false);
    });

    it("links its page on SITE_URL and keeps the endpoint on the origin the tokens are bound to", () => {
        const card = serverCard(ON) as { remotes: Array<{ url: string }>; websiteUrl: string };

        expect(card.websiteUrl).toBe(`${SITE_URL}/en/agents`);
        expect(card.remotes[0]?.url).toBe("https://app.example/mcp");
        expect(new URL(SITE_URL).origin).not.toBe("https://app.example");
    });

    it("answers 404 while the server is off or has no origin", async () => {
        expect((await serverCardResponse(OFF, get("/mcp/server-card"))).status).toBe(404);
        expect((await serverCardResponse({ MCP_ENABLED: "1" }, get("/mcp/server-card"))).status).toBe(404);
        expect((await serverCardResponse({}, get("/mcp/server-card"))).status).toBe(404);
        expect(serverCard(OFF)).toBeUndefined();
    });
});

describe("the API catalog (RFC 9727)", () => {
    it("is a Linkset with the profile of the RFC, and links the API to its OpenAPI file and both reference pages", async () => {
        const response = apiCatalogResponse(ON, get("/.well-known/api-catalog"));
        const body = (await response.json()) as { linkset: Array<Record<string, Array<{ href: string; type?: string }> | string>> };

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe(`application/linkset+json; profile="${API_CATALOG_PROFILE}"`);
        expect(body.linkset[0]?.["anchor"]).toBe("https://app.example/api/v1");
        expect(body.linkset[0]?.["service-desc"]).toStrictEqual([{ href: `https://app.example${OPENAPI_PATH}`, type: "application/json" }]);
        // The pages are on the site (their canonical address); the API and its file are on the origin the tokens are bound to.
        expect((body.linkset[0]?.["service-doc"] as Array<{ href: string }>).map((link) => link.href)).toStrictEqual([`${SITE_URL}${API_DOC_PATHS.de}`, `${SITE_URL}${API_DOC_PATHS.en}`]);
    });

    it("answers a HEAD with the Link header of the RFC and no body", async () => {
        const response = apiCatalogResponse(ON, get("/.well-known/api-catalog", { method: "HEAD" }));

        expect(response.headers.get("link")).toBe('</.well-known/api-catalog>; rel="api-catalog"');
        expect(await response.text()).toBe("");
    });

    it("answers 404 while the agent pages are off", () => {
        expect(apiCatalogResponse(OFF, get("/.well-known/api-catalog")).status).toBe(404);
        expect(apiCatalog(OFF)).toBeUndefined();
    });
});

describe("robots.txt", () => {
    const robots = readFileSync(new URL("../../public/robots.txt", import.meta.url), "utf8");
    const rules = robots.split("\n").filter((line) => /^(Allow|Disallow):/u.test(line));

    it("still disallows /api/ and allows the OpenAPI file before it, so a crawler that takes the first match can read it", () => {
        expect(rules).toContain("Disallow: /api/");
        expect(rules).toContain(`Allow: ${OPENAPI_PATH}`);
        expect(rules.indexOf(`Allow: ${OPENAPI_PATH}`)).toBeLessThan(rules.indexOf("Disallow: /api/"));
    });

    it("leaves the pages and the discovery documents of the agent section crawlable", () => {
        for (const path of ["/ki-agenten", "/en/agents", "/mcp/server-card", "/.well-known/api-catalog", "/llms.txt"]) {
            expect(rules.filter((rule) => rule.startsWith("Disallow:")).some((rule) => path.startsWith(rule.slice("Disallow: ".length)))).toBe(false);
        }
    });
});
