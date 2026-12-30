/**
 * The MCP server card: a static JSON document that tells a client where the server is before it connects. It follows the server-card
 * extension of the Model Context Protocol (SEP-2127). Read on 2026-12-13: the SEP file (`seps/2127-mcp-server-cards.md` of
 * `modelcontextprotocol/modelcontextprotocol`) says "Status: Final", and the extension's own repository (`modelcontextprotocol/ext-server-card`)
 * still calls its work experimental and not yet an accepted extension. Everything that depends on the text is in this one file, so a change
 * is one edit here:
 *
 * - the address: the text reserves `GET <streamable-http-url>/server-card`, so `/mcp/server-card`;
 * - the media type `application/mcp-server-card+json`, the CORS headers, `Cache-Control` and an `ETag`;
 * - the fields: only the ones of its schema. The tools are not part of a card (a client lists them once connected), the authorisation
 *   metadata and the scopes go under one namespaced `_meta` key. The card's `name` is the reverse-DNS name the server announces as its
 *   `serverInfo` name (`MCP_SERVER`), because what a client sees once connected SHOULD NOT contradict the card.
 * - the origins: the endpoint and the OAuth metadata are on the origin the tokens are bound to; `websiteUrl`, a page, is on `SITE_URL`.
 *
 * With `MCP_ENABLED=0`, or without an origin, there is no card: the route answers 404 like `/mcp` does.
 */
import { SITE_URL } from "../../src/brand.js";
import { MCP_PATH, MCP_READ, MCP_SERVER, MCP_WRITE, mcpEndpoint } from "./catalog.js";
import type { McpAuthEnv } from "./catalog.js";

export const SERVER_CARD_PATH = `${MCP_PATH}/server-card`;
export const SERVER_CARD_TYPE = "application/mcp-server-card+json";
/** The `$schema` the draft requires on every card. */
export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";

/** The domain reversed, as the names and `_meta` keys want it: `de.lanthari`. */
const REVERSED_DOMAIN = new URL(SITE_URL).hostname.split(".").reverse().join(".");
/** The key of this server's own data in `_meta`. */
const META_KEY = `${REVERSED_DOMAIN}/server`;

/** The card, or `undefined` while the server is off. `remotes[0].url` is the resource the tokens are bound to. */
export const serverCard = (env: McpAuthEnv): Record<string, unknown> | undefined => {
    const endpoint = mcpEndpoint(env);

    if (endpoint === undefined) {
        return undefined;
    }

    const origin = new URL(endpoint).origin;

    return {
        $schema: SERVER_CARD_SCHEMA,
        _meta: {
            [META_KEY]: {
                authorizationServerMetadata: `${origin}/.well-known/oauth-authorization-server/api/auth`,
                protectedResourceMetadata: `${origin}/.well-known/oauth-protected-resource${MCP_PATH}`,
                scopes: [MCP_READ, MCP_WRITE],
                status: "Follows the MCP server card extension (SEP-2127), which its SEP file lists as Final and its extension repository still lists as experimental. The shape may change.",
            },
        },
        description: "Reads a website's check findings as a work order, marks them and starts checks.",
        name: MCP_SERVER.name,
        remotes: [
            {
                headers: [{ description: "A personal token, for CI and agents without a browser. Not needed with the OAuth sign-in.", isRequired: false, isSecret: true, name: "x-api-key" }],
                type: "streamable-http",
                url: endpoint,
            },
        ],
        title: "Lanthari",
        version: MCP_SERVER.version,
        websiteUrl: `${SITE_URL}/en/agents`,
    };
};

const CORS = {
    "access-control-allow-headers": "Content-Type, If-None-Match",
    "access-control-allow-methods": "GET",
    "access-control-allow-origin": "*",
    "access-control-expose-headers": "ETag",
} as const;

const entityTag = async (body: string): Promise<string> => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));

    return `"${[...new Uint8Array(digest).slice(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}"`;
};

/** Whether an `If-None-Match` value names the tag: a list of tags, `*` and weak (`W/`) tags count, as for a `GET` (RFC 9110, section 13.1.2). */
export const matchesTag = (header: string | null, etag: string): boolean =>
    header !== null &&
    header
        .split(",")
        .map((value) => value.trim().replace(/^W\//u, ""))
        .some((value) => value === "*" || value === etag);

/** `GET /mcp/server-card`: the card, a 304 for a matching `If-None-Match`, 404 while the server is off. */
export const serverCardResponse = async (env: McpAuthEnv, request: Request): Promise<Response> => {
    const card = serverCard(env);

    if (card === undefined) {
        return new Response("Not found", { status: 404 });
    }

    if (request.method === "OPTIONS") {
        return new Response(null, { headers: CORS, status: 204 });
    }

    const body = JSON.stringify(card);
    const etag = await entityTag(body);
    const headers = { ...CORS, "cache-control": "public, max-age=3600", "content-type": SERVER_CARD_TYPE, etag };

    return matchesTag(request.headers.get("if-none-match"), etag) ? new Response(null, { headers, status: 304 }) : new Response(body, { headers });
};
