/**
 * The API catalog of RFC 9727: `/.well-known/api-catalog` answers a Linkset (RFC 9264, `application/linkset+json`) that links the API's
 * address to its OpenAPI file and to the pages that describe it. The API and its file are on the origin the tokens are bound to; the pages are
 * on `SITE_URL`, where their canonical address is. The catalog is published with the rest of the agent pages, so it is
 * off while the MCP server is off (`MCP_ENABLED=0`, or no `BETTER_AUTH_URL`): the pages it links to answer 404 then.
 */
import { SITE_URL } from "../../src/brand.js";
import { mcpOrigin } from "../mcp/catalog.js";
import type { McpAuthEnv } from "../mcp/catalog.js";

export const API_CATALOG_PATH = "/.well-known/api-catalog";
export const API_PREFIX_PATH = "/api/v1";
export const OPENAPI_PATH = `${API_PREFIX_PATH}/openapi.json`;
/** Why a 402 answers, as `error.reason` (`lunora/api/routes.ts`): the plan has no API, or the plan's monthly allowance of checks on request is used up. The OpenAPI file and the API page read this list. */
export const PAYMENT_REASONS = ["no_api", "allowance"] as const;
/** The pages that describe the API, one per language. */
export const API_DOC_PATHS = { de: "/ki-agenten/api", en: "/en/agents/api" } as const;
/** The profile the RFC asks the Linkset to name. */
export const API_CATALOG_PROFILE = "https://www.rfc-editor.org/info/rfc9727";

export const apiCatalog = (env: McpAuthEnv): Record<string, unknown> | undefined => {
    const origin = mcpOrigin(env);

    if (origin === undefined) {
        return undefined;
    }

    return {
        linkset: [
            {
                anchor: `${origin}${API_PREFIX_PATH}`,
                "service-desc": [{ href: `${origin}${OPENAPI_PATH}`, type: "application/json" }],
                "service-doc": [
                    { href: `${SITE_URL}${API_DOC_PATHS.de}`, hreflang: ["de"], type: "text/html" },
                    { href: `${SITE_URL}${API_DOC_PATHS.en}`, hreflang: ["en"], type: "text/html" },
                ],
            },
        ],
    };
};

/** The `Link` header of the RFC's section 3: it names the catalog itself, on a `GET` as on a `HEAD`. */
const CATALOG_LINK = `<${API_CATALOG_PATH}>; rel="api-catalog"`;

/** `GET` and `HEAD /.well-known/api-catalog`; 404 while the agent pages are off. */
export const apiCatalogResponse = (env: McpAuthEnv, request: Request): Response => {
    const catalog = apiCatalog(env);

    if (catalog === undefined) {
        return new Response("Not found", { status: 404 });
    }

    const headers = {
        "cache-control": "public, max-age=3600",
        "content-type": `application/linkset+json; profile="${API_CATALOG_PROFILE}"`,
        link: CATALOG_LINK,
    };

    return new Response(request.method === "HEAD" ? null : JSON.stringify(catalog), { headers });
};
